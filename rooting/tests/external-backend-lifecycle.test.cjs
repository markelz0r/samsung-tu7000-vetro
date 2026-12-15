'use strict';
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
    const oldEnv = process.env.VETRO_ROOT_BACKEND;
    process.env.VETRO_ROOT_BACKEND = 'tiz0wn-queue';
    const timers = [];
    const files = {};
    let opts, sdbCalls = 0, rsaCalls = 0, archivePrepares = 0, tunnelCalls = 0;
    const fakeFs = {
        readFileSync(p) { if (files[p] != null) return files[p]; const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; },
        writeFileSync(p, data) { files[p] = String(data); }, appendFileSync(p, data) { files[p] = (files[p] || '') + String(data); },
        statSync(p) { if (files[p] == null) throw new Error('ENOENT'); return {size: Buffer.byteLength(files[p])}; },
        unlinkSync() {}, readdirSync() { return []; }, mkdirSync() {}
    };
    function Queue(opts_) {
        opts = opts_; this.log = []; this.channel = {hmac: false, authentication: 'DAC 0777 queue', drops: []};
        this.start = cb => cb(0); this.close = () => { this.closed = true; };
        this.reconnect = () => { this.reconnects = (this.reconnects || 0) + 1; };
        this.execute = command => Promise.resolve({exit_code: 0, timed_out: false, stdout: command, stderr: ''});
    }
    const dependencies = {
        fs: fakeFs,
        crypto: {randomBytes: () => Buffer.alloc(8), generateKeyPairSync: () => { rsaCalls++; return {}; }},
        './sdb.js': {connect: () => { sdbCalls++; return Promise.resolve({}); }, exec: () => { sdbCalls++; return Promise.resolve(''); }, close: () => {}},
        './root-agent.js': {RootAgentServer: function () { throw new Error('stock TCP server not expected'); }},
        './tiz0wn-agent.js': {Tiz0wnQueueAgent: Queue},
        './sdb-tunnel.js': {TunnelServer: function () { this.start = cb => { tunnelCalls++; cb(null, 26201); }; this.close = () => {}; }},
        './root-preflight.js': {checkTarget: () => { throw new Error('stock preflight not expected'); }},
        './root-preflight-capture.js': {createRunner: () => () => Promise.resolve('')}
    };
    const context = vm.createContext({module: {exports: {}}, require: name => Object.prototype.hasOwnProperty.call(dependencies, name)
        ? dependencies[name] : name[0] === '.' ? require(path.join(root, 'service', name)) : require(name),
        __dirname: path.join(root, 'service'), Buffer, process, console,
        setTimeout(fn, ms) { const timer = {fn, ms}; timers.push(timer); return timer; }, clearTimeout(timer) { if (timer) timer.cleared = true; }});
    vm.runInContext(fs.readFileSync(path.join(root, 'service/platform.js'), 'utf8'), context);
    context.prepare = () => { archivePrepares++; };
    return {context, provider: context.module.exports, timers, files, options: () => opts,
        counts: () => ({sdbCalls, rsaCalls, archivePrepares, tunnelCalls}), restore: () => {
            if (oldEnv === undefined) delete process.env.VETRO_ROOT_BACKEND; else process.env.VETRO_ROOT_BACKEND = oldEnv;
        }};
}

(async function () {
    const f = fixture();
    f.context.rootPhase = function (phase) { f.context.state.rooting.phase = phase; };
    assert.equal(f.provider.status().rooting.backend, 'tiz0wn-queue');
    f.provider.start(); await flush();
    assert.deepEqual(f.counts(), {sdbCalls: 0, rsaCalls: 0, archivePrepares: 0, tunnelCalls: 1},
        'queue bypasses SDB/RSA/archive but retains the independent SDB access service');
    assert.equal(f.provider.status().prepared, true, 'existing external root is marked prepared');
    assert.equal(f.provider.status().preparedRuntime, 'external');
    assert.equal(f.provider.status().agentPort, 0);
    assert.equal(f.provider.status().channel.hmac, false, 'status does not claim cryptographic queue authentication');
    assert.equal(typeof f.options().onClose, 'function');
    const identity = {pid: 1, uid: 0, euid: 0, gid: 0, egid: 0, cap_eff: 'ff', smack: 'System::Privileged'};
    const up = {identity, _socket: {destroy() {}}, execute: command => Promise.resolve({exit_code: 0, stdout: command, stderr: '', timed_out: false})};
    f.options().onConnect(up); await flush();
    assert.equal(f.provider.status().rooting.phase, 'connected');
    assert.deepEqual(f.provider.status().agent.uid, 0);
    assert.equal(f.provider.status().agent.euid, 0);
    assert.equal(f.provider.status().agent.egid, 0);
    assert.equal(f.provider.status().agent.smack, 'System::Privileged');
    assert.equal((await f.provider.execute('id', 1000)).stdout, 'id');
    assert.equal(f.provider.setApplicationsEnabled(['com.test.app'], false) instanceof Promise, true);
    await f.provider.setApplicationsEnabled(['com.test.app'], false);
    await assert.rejects(f.provider.install('testPkg', '/tmp/test.wgt'), error => error.submitted === false && error.code === 'platformUnsupported');
    assert.equal(f.counts().sdbCalls, 0, 'unavailable install is not submitted anywhere');
    f.options().onClose(new Error('queue gone')); await flush();
    assert.equal(f.provider.status().agent.connected, false);
    assert.equal(f.provider.status().rooting.failure.code, 'agent-disconnected');
    assert.equal(f.provider.status().rooting.phase, 'agent-callback');
    assert.equal(f.context.agentServer.reconnects >= 2, true, 'queue reconnects immediately after loss');
    f.options().onConnect(up); f.provider.stop();
    assert.equal(f.provider.status().running, false);
    assert.equal(f.provider.status().agent.connected, false);
    f.options().onClose(new Error('late close'));
    assert.equal(f.provider.status().rooting.phase, 'stopped', 'late loss cannot change stopped state');
    f.provider.start();
    assert.equal(f.provider.status().prepared, true);
    f.provider.stop(); f.restore();
    console.log('PASS direct external queue lifecycle: explicit backend, no SDB/archive/RSA, prepared status, full identity, stop/reconnect, install submitted=false');
})().catch(error => { console.error(error); process.exitCode = 1; });
