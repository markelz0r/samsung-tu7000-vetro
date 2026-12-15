'use strict';
const assert = require('assert').strict;
const fs = require('fs');
const os = require('os');
const path = require('path');
const {Tiz0wnQueueAgent, parseResult, parseIdentity, HEALTH_COMMAND} = require('../service/tiz0wn-agent.js');

const flush = () => new Promise(resolve => setImmediate(resolve));
async function waitFor(fn, message) {
    for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
    assert.fail(message || 'condition not reached');
}
function fixture(options) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vetro-tiz0wn-'));
    const inbox = path.join(root, 'cmd', 'in'), outbox = path.join(root, 'cmd', 'out');
    fs.mkdirSync(inbox, {recursive: true}); fs.mkdirSync(outbox);
    const events = [];
    const agent = new Tiz0wnQueueAgent(Object.assign({root, pollMs: 2, graceMs: 20, lateMaxMs: 30,
        onConnect: conn => events.push({up: conn}), onClose: error => events.push({down: error})}, options || {}));
    function publish(name, stdout, rc, interrupted) {
        fs.writeFileSync(path.join(outbox, name + '.txt'),
            `<<<TIZ0WN ${name} start uptime=1 uid=0\n${stdout}<<<TIZ0WN ${name} end rc=${rc}${interrupted ? ' interrupted' : ''}\n`);
        fs.writeFileSync(path.join(outbox, name + '.done'), `rc=${rc} utc=2026-12-14T00:00:00Z\n`);
    }
    function health() {
        const name = fs.readdirSync(inbox).find(x => x.endsWith('.sh')).slice(0, -3);
        publish(name, 'VETRO-ID\t123\t0\t0\t0\t0\t0000003fffffffff\tSystem::Privileged\n', 0);
        return name;
    }
    return {agent, root, inbox, outbox, events, publish, health};
}

(async function () {
    // Exact framing uses the first start, the last matching end and the .done pin.
    assert.deepEqual(parseResult('job1',
        '<<<TIZ0WN job1 start uptime=1 uid=0\nhello\n' +
        '<<<TIZ0WN job1 start spoofed\n<<<TIZ0WN job1 end rc=0\n' +
        '<<<TIZ0WN other end rc=9\n<<<TIZ0WN job1 end rc=17\n',
        'rc=17 utc=2026-12-14T00:00:00Z\n'),
    {exit_code: 17, timed_out: false,
        stdout: 'hello\n<<<TIZ0WN job1 start spoofed\n<<<TIZ0WN job1 end rc=0\n<<<TIZ0WN other end rc=9\n', stderr: ''});
    assert.throws(() => parseResult('job1', '<<<TIZ0WN job1 start uptime=1 uid=0\nx<<<TIZ0WN job1 end rc=0\n', 'rc=1 utc=now\n'), /end frame/, 'pin and frame must agree');
    assert.throws(() => parseResult('job1', 'x\ny', 'garbage'), /pin/);
    assert.equal(parseResult('job1', '<<<TIZ0WN job1 start uptime=1 uid=0\nx<<<TIZ0WN job1 end rc=124\n', 'rc=124 utc=now\n').timed_out, true);
    assert.equal(parseResult('job1', '<<<TIZ0WN job1 start uptime=1 uid=0\nx<<<TIZ0WN job1 end rc=137 interrupted\n', 'rc=137 utc=now\n').timed_out, true);
    assert.deepEqual(parseIdentity('VETRO-ID\t1\t0\t0\t0\t0\tff\tSystem::Privileged\n'),
        {pid: 1, uid: 0, euid: 0, gid: 0, egid: 0, cap_eff: 'ff', smack: 'System::Privileged'});
    assert.throws(() => parseIdentity('VETRO-ID\t1\t0\t1\t0\t0\tff\tlabel\n'), /health/);
    assert(HEALTH_COMMAND.includes('/proc/self/status') && HEALTH_COMMAND.includes('/proc/self/attr/current'));
    console.log('PASS exact result/start/end/.done parser and full root health identity');

    const f = fixture({lateMaxMs: 300});
    f.agent.start();
    assert.equal(fs.readdirSync(f.inbox).filter(x => x.endsWith('.hmac')).length, 0, 'no bogus queue authentication files');
    assert.equal(f.events.length, 0, 'publishing a job alone does not prove root');
    const healthName = f.health();
    fs.unlinkSync(path.join(f.inbox, healthName + '.sh')); // privileged agent claimed it
    await waitFor(() => f.events.length === 1, 'health response connects');
    assert.equal(f.agent.channel.hmac, false, 'queue status does not overclaim HMAC');
    assert.equal(f.agent.channel.authentication, 'DAC 0777 queue');
    assert.equal(f.events[0].up.identity.uid, 0);
    assert.equal(f.events[0].up.identity.euid, 0);
    assert.equal(f.events[0].up.identity.egid, 0);
    assert.equal(f.events[0].up.identity.cap_eff, '0000003fffffffff');
    assert.equal(f.events[0].up.identity.smack, 'System::Privileged');
    const executive = f.events[0].up;
    const execution = executive.execute('printf identity', 1000);
    await waitFor(() => fs.readdirSync(f.inbox).some(x => x !== healthName + '.sh' && x.endsWith('.sh')));
    const commandName = fs.readdirSync(f.inbox).filter(x => x.endsWith('.sh')).map(x => x.slice(0, -3)).find(x => x !== healthName);
    f.publish(commandName, 'command output', 7);
    fs.unlinkSync(path.join(f.inbox, commandName + '.sh'));
    const commandResult = await execution;
    assert.equal(commandResult.exit_code, 7);
    assert.equal(commandResult.stdout, 'command output');
    console.log('PASS onConnect returns identity and execute; health and output queue files are consumed');

    // One in flight; disconnect settles callers without automatic resubmission.
    const one = f.agent.execute('printf one', 1000);
    await waitFor(() => fs.readdirSync(f.inbox).some(x => x.endsWith('.sh')));
    const first = fs.readdirSync(f.inbox).find(x => x.endsWith('.sh')).slice(0, -3);
    const two = f.agent.execute('printf two', 1000);
    const three = f.agent.execute('printf three', 1000);
    assert.equal(fs.readdirSync(f.inbox).filter(x => x.endsWith('.sh')).length, 1, 'the agent runs only one submitted job at a time');
    f.publish(first, 'one', 0);
    fs.unlinkSync(path.join(f.inbox, first + '.sh'));
    assert.equal((await one).stdout, 'one');
    await waitFor(() => fs.readdirSync(f.inbox).some(x => x.endsWith('.sh')));
    const abandoned = fs.readdirSync(f.inbox).filter(x => x.endsWith('.sh'));
    const beforeReconnect = f._session;
    executive._socket.destroy();
    await assert.rejects(two, error => error.code === 'no-root-agent');
    await assert.rejects(three, error => error.code === 'no-root-agent');
    assert.equal(f.events.filter(x => x.down).length, 1, 'socket-shaped close drives lifecycle loss');
    abandoned.forEach(x => fs.unlinkSync(path.join(f.inbox, x))); // the external agent claims its input
    f.agent.reconnect();
    const health2 = fs.readdirSync(f.inbox).find(x => x.endsWith('.sh')).slice(0, -3);
    f.publish(health2, 'VETRO-ID\t124\t0\t0\t0\t0\tff\tSystem::Privileged\n', 0);
    fs.unlinkSync(path.join(f.inbox, health2 + '.sh'));
    await waitFor(() => f.events.filter(x => x.up).length === 2);
    assert.equal(f._session, beforeReconnect, 'job namespace remains unique across reconnects');
    assert.equal(fs.readdirSync(f.inbox).filter(x => x.endsWith('.sh')).length, 0, 'disconnect does not resubmit uncertain commands');
    const next = f.events.filter(x => x.up)[1].up.execute('printf next', 1000);
    await waitFor(() => fs.readdirSync(f.inbox).some(x => x.endsWith('.sh')));
    const nextName = fs.readdirSync(f.inbox).find(x => x.endsWith('.sh')).slice(0, -3);
    f.publish(nextName, 'next', 0);
    fs.unlinkSync(path.join(f.inbox, nextName + '.sh'));
    assert.equal((await next).stdout, 'next');

    const late = f.agent.execute('printf late', 100);
    await waitFor(() => fs.readdirSync(f.inbox).some(x => x.endsWith('.sh')));
    const lateName = fs.readdirSync(f.inbox).find(x => x.endsWith('.sh')).slice(0, -3);
    await assert.rejects(late, error => error.code === 'command-timeout');
    f.publish(lateName, 'late', 0);
    fs.unlinkSync(path.join(f.inbox, lateName + '.sh'));
    await waitFor(() => f.agent.channel.lateAnswers === 1);
    assert.equal(f.events.filter(x => x.down).length, 1, 'a late answer frees the channel without dropping it');
    const silent = f.agent.execute('printf silent', 100);
    silent.catch(() => {}); // rejection is asserted below, after the late-answer assertion
    await waitFor(() => fs.readdirSync(f.inbox).some(x => x.endsWith('.sh')));
    await assert.rejects(silent, error => error.code === 'command-timeout');
    await waitFor(() => f.events.filter(x => x.down).length === 2, 'persistent silence drops the channel');
    f.agent.close();
    console.log('PASS one-at-a-time queue, no resubmit, timeouts, late answers and reconnect');

    // A malformed health answer before onConnect used to leave _conn and
    // _connecting clear without producing onClose, so nothing ever retried.
    const stale = fixture();
    stale.agent.start();
    const staleHealth = fs.readdirSync(stale.inbox).find(x => x.endsWith('.sh')).slice(0, -3);
    stale.publish(staleHealth, 'not a health identity\n', 0);
    fs.unlinkSync(path.join(stale.inbox, staleHealth + '.sh'));
    await waitFor(() => fs.readdirSync(stale.inbox).some(x => x.endsWith('.sh')), 'health failure retries without onClose');
    const freshHealth = fs.readdirSync(stale.inbox).find(x => x.endsWith('.sh')).slice(0, -3);
    stale.publish(freshHealth, 'VETRO-ID\t125\t0\t0\t0\t0\tff\tSystem::Privileged\n', 0);
    fs.unlinkSync(path.join(stale.inbox, freshHealth + '.sh'));
    await waitFor(() => stale.events.filter(x => x.up).length === 1, 'healthy generation after stale result');
    assert.equal(stale.events.filter(x => x.down).length, 1);
    stale.agent.close();
    await flush();

    // close() must make the running flag false before an onClose-driven
    // synchronous reconnect can enqueue another health job.
    const closing = fixture();
    closing.agent.start();
    const closeHealth = closing.health();
    fs.unlinkSync(path.join(closing.inbox, closeHealth + '.sh'));
    await waitFor(() => closing.events.length === 1);
    closing.agent.close();
    await flush();
    assert.equal(closing._current == null, true, 'closed generation owns no job');
    assert.equal((closing._queue || []).length, 0, 'closed generation enqueues no health retry');
    assert.equal(fs.readdirSync(closing.inbox).filter(x => x.endsWith('.sh')).length, 0, 'close leaves no queued health input');
    closing.agent.close();
    console.log('PASS stale health answers and close/reconnect generations cannot wedge the queue');

    const q = fixture();
    q.agent._running = true; q.agent._connecting = true; q.agent._conn = {execute() {}};
    q.agent._current = {name: 'queue-pending', command: 'true', timeoutMs: 120000, timer: setTimeout(() => {}, 60000), settled: false,
        resolve: () => {}, reject: () => {}};
    const waits = [];
    for (let i = 0; i < 32; i++) waits.push(q.agent.execute('true', 1000).catch(error => error));
    await assert.rejects(q.agent.execute('true', 1000), error => error.code === 'agent-busy');
    q.agent.close(); await Promise.all(waits);
    await assert.rejects(q.agent.execute('true'), error => error.code === 'no-root-agent');
    const source = fs.readFileSync(path.join(__dirname, '../service/tiz0wn-agent.js'), 'utf8');
    assert(!source.includes('require(\'child_process\')'), 'backend does not spawn through child_process');
    assert(!/generateKeyPair|createSign/.test(source), 'backend has no RSA operations');
    console.log('PASS 32-command bound, stop, disconnected errors, no child_process/RSA');

    f.agent.close(); q.agent.close();
})().catch(error => { console.error(error); process.exitCode = 1; });
