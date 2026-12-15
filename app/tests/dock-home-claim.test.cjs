'use strict';
// The Home claim on the TU7000 profile (runtime.claimAtStart). The launcher claims Home at its own start (--claim-at-start), and the
// supervision keeps the claim with the launcher that runs: one `claim` down the FIFO when tvlauncher.homeclaim does not name it, one renewal
// after a wake, never more than three requests per process and wake, one at a time, nothing while the launcher is off. Stock is unchanged.
const assert = require('assert').strict;
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const build = require('../build.cjs');

const serviceDir = path.join(__dirname, '..', 'service');
const runtimePath = path.join(serviceDir, 'dock-runtime.js');
const runtimeSource = () => build.collectFiles().find(file => decodeURIComponent(file.uri) === 'service/dock-runtime.js').data.toString();
const stockSource = runtimeSource();
process.env.VETRO_TIZEN55 = '1';
let tizenSource;
try { tizenSource = runtimeSource(); } finally { delete process.env.VETRO_TIZEN55; }

function loadDock(source) {
    delete require.cache[runtimePath];
    const context = {module: {exports: {}}};
    vm.runInNewContext(source, context);
    require.cache[runtimePath] = context.module;
    ['dock.js', 'key-routing.js', 'volume-keys.js'].forEach(name => { delete require.cache[path.join(serviceDir, name)]; });
    return require('../service/dock.js');
}

const unwrap = cmd => /^echo \S+ \| base64 -d \| sh$/.test(cmd) ? Buffer.from(cmd.split(' ')[1], 'base64').toString() : cmd;

// A TV with a launcher that runs (pid), a claim file (claim: the pid it names, or null), a FIFO, and a launcher that grants or refuses the
// grab it is asked for (grant). Every `claim` that reaches the launcher is in tv.requests.
function fixture(dockModule, state) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vetro-claim-'));
    const dir = path.join(tmp, 'dock');
    fs.mkdirSync(path.join(dir, 'res'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'tvlauncher-dotnet.dll'), 'x');
    fs.writeFileSync(path.join(dir, 'res', 'glass_tile.png'), 'x');
    const stateFile = path.join(tmp, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify(Object.assign({enabled: true}, state || {})));
    const tv = {running: true, pid: 2252, claim: 2252, fifo: true, grant: true, requests: [], scripts: [], clock: 1000000, hold: null};
    const execute = async function (cmd) {
        const script = unwrap(cmd);
        tv.scripts.push(script);
        if (script.includes('echo claim >&3')) {
            if (tv.hold) await tv.hold;
            const pid = +/\[ "\$p" = "(\d+)" \]/.exec(script)[1];
            if (!tv.running || pid !== tv.pid || !tv.fifo) return {exit_code: 0, stdout: ''};
            tv.requests.push(pid);
            tv.claim = tv.grant ? tv.pid : null;   // the launcher writes the file on a grant and removes it on a refusal
            return {exit_code: 0, stdout: 'sent\n'};
        }
        if (script.includes('echo "dock=')) {
            const dock = 'dock=' + (tv.running ? tv.pid : ''), claim = 'claim=' + (tv.claim == null ? '' : tv.claim);
            if (script.includes('echo "log:"')) return {exit_code: 0, stdout: dock + '\nhome=0\n' + claim + '\nlog:\n12:00:00.000 home: claim granted\n'};
            return {exit_code: 0, stdout: dock + '\n' + claim + '\n'};
        }
        throw new Error('unexpected command: ' + script.slice(0, 160));
    };
    const dock = new dockModule.Dock({execute: execute, dir: dir, stateFile: stateFile, appsFile: path.join(tmp, 'apps.tsv'),
        inputsFile: path.join(tmp, 'inputs.tsv'), allAppsFile: path.join(tmp, 'allapps.tsv'),
        sleep: async ms => { tv.clock += ms; }, now: () => tv.clock, uptime: () => 100, serviceStart: 1000});
    return {dock, tv, tmp, done: () => fs.rmSync(tmp, {recursive: true, force: true})};
}

async function rounds(f, n) {
    for (let i = 0; i < n; i++) { f.tv.clock += 10000; assert.equal(await f.dock.supervise(true), 'running'); }
}

(async function () {
    let dockModule = loadDock(tizenSource);
    try {
        // The scripts: the running check and the probe read the claim file, the stop takes it away with the pid file.
        let f = fixture(dockModule);
        await f.dock.check();
        const checkScript = f.tv.scripts[0];
        assert.ok(checkScript.includes('read -r c < /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.homeclaim; echo "claim=$c"'), 'the cheap check reads the claim file');
        assert.ok(!checkScript.includes('base64'), 'the cheap check stays one unwrapped line');
        const probed = await f.dock.probe();
        assert.equal(probed.claim, 2252, 'the probe reads it too');
        assert.equal(probed.log, '12:00:00.000 home: claim granted', 'the claim line is not mistaken for the log');
        assert.ok(f.dock.stopLines().endsWith('rm -f /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.pid /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.homeclaim'),
            'a launcher switched off leaves no claim file behind');
        assert.ok(/ --hidden --claim-home --claim-at-start( --service-port \d+)? --home-code 63 --kill-on-home /.test(f.dock.startScript()),
            'the launcher claims Home at its start and answers the remote\'s own Home');
        f.done();

        // Custom launcher mode claims at start too, on the window it maps for a moment.
        f = fixture(dockModule, {customApp: 'com.example.home'});
        assert.ok(f.dock.startScript().includes(' --hidden --claim-home --claim-at-start --no-premap --no-warmup --home-launch com.example.home'));
        f.done();

        // The claim is held by the running launcher: nothing is asked, round after round.
        f = fixture(dockModule);
        await rounds(f, 4);
        assert.deepEqual(f.tv.requests, [], 'a held claim is left alone');
        assert.deepEqual((await f.dock.status()).homeClaim, {held: true, requests: 0, gaveUp: false});

        // A launcher started again (the web UI switch, a setting, a rebuild, the supervision after power-off) whose grab at start was refused:
        // one request, the launcher grants it, nothing more.
        f.tv.pid = 2400; f.tv.claim = null;
        await rounds(f, 1);
        assert.deepEqual(f.tv.requests, [2400], 'one claim for the new launcher');
        await rounds(f, 3);
        assert.deepEqual(f.tv.requests, [2400], 'granted: not asked again');
        assert.deepEqual((await f.dock.status()).homeClaim, {held: true, requests: 0, gaveUp: false});

        // A claim file left by an earlier launcher names a pid that is not the running one: asked for.
        f.tv.pid = 2500;   // tv.claim still says 2400
        await rounds(f, 1);
        assert.deepEqual(f.tv.requests, [2400, 2500], 'a stale claim file is not taken for a claim');
        f.done();

        // A compositor that keeps refusing: three requests for that launcher, then the service stops and the status says so.
        f = fixture(dockModule);
        f.tv.claim = null; f.tv.grant = false;
        await rounds(f, 6);
        assert.deepEqual(f.tv.requests, [2252, 2252, 2252], 'at most three requests per launcher process');
        assert.deepEqual((await f.dock.status()).homeClaim, {held: false, requests: 3, gaveUp: true});
        // A new launcher process gets its own three.
        f.tv.pid = 2600;
        await rounds(f, 5);
        assert.deepEqual(f.tv.requests.slice(3), [2600, 2600, 2600]);
        // So does a wake: the compositor may answer after the standby.
        f.tv.grant = true;
        f.dock.noteWake();
        await rounds(f, 3);
        assert.deepEqual(f.tv.requests.slice(6), [2600], 'one request after the wake, granted');
        assert.deepEqual((await f.dock.status()).homeClaim, {held: true, requests: 0, gaveUp: false});
        f.done();

        // The launcher's FIFO is not there yet (it is made after the warm-up): nothing went out, so nothing is counted.
        f = fixture(dockModule);
        f.tv.claim = null; f.tv.fifo = false;
        await rounds(f, 5);
        assert.deepEqual(f.tv.requests, []);
        assert.equal((await f.dock.status()).homeClaim.requests, 0, 'a word that did not go out is not a request');
        f.tv.fifo = true;
        await rounds(f, 1);
        assert.deepEqual(f.tv.requests, [2252], 'asked as soon as the FIFO is there');
        f.done();

        // After a wake the held claim is renewed once (the compositor may have dropped the grab over the standby).
        f = fixture(dockModule);
        await rounds(f, 2);
        f.dock.noteWake();
        await rounds(f, 3);
        assert.deepEqual(f.tv.requests, [2252], 'one renewal after a wake reported by the plugin (agent back)');
        // A standby the plugin did not see: the supervision's own clock gap is a wake too.
        f.tv.clock += 3 * 3600 * 1000;
        assert.equal(await f.dock.supervise(true), 'running');
        assert.deepEqual(f.tv.requests, [2252, 2252], 'one renewal after a gap in the supervision');
        await rounds(f, 3);
        assert.deepEqual(f.tv.requests, [2252, 2252], 'and no more');
        f.done();

        // One request at a time: a second round while the first request is out sends nothing.
        f = fixture(dockModule);
        f.tv.claim = null;
        let release; f.tv.hold = new Promise(r => { release = r; });
        const p = {running: true, pid: 2252, claim: null, cheap: true};
        const first = f.dock.keepHomeClaim(p), second = f.dock.keepHomeClaim(p);
        release(); await Promise.all([first, second]);
        assert.deepEqual(f.tv.requests, [2252], 'no duplicate request while one is pending');
        f.done();

        // The launcher switched off in the web UI: the supervision does nothing, so nothing is asked.
        f = fixture(dockModule, {enabled: false});
        f.tv.claim = null;
        assert.equal(await f.dock.supervise(true), null);
        assert.deepEqual(f.tv.requests, []);
        assert.ok(!f.tv.scripts.some(s => s.includes('echo claim')));
        f.done();

        // A launcher that is not running is never asked (the start claims at start).
        f = fixture(dockModule);
        await f.dock.keepHomeClaim({running: false, pid: null, claim: null});
        await f.dock.keepHomeClaim({running: true, pid: 2252});   // no claim read (a probe that failed to say): nothing to decide on
        assert.deepEqual(f.tv.requests, []);
        f.done();
    } finally {
        dockModule = loadDock(stockSource);
    }

    // Stock: no claim file is read, nothing is asked, the status has no homeClaim, the start has no --claim-at-start.
    {
        const f = fixture(dockModule);
        f.tv.claim = null;
        await f.dock.check();
        assert.ok(!f.tv.scripts[0].includes('homeclaim'), 'the stock check is unchanged');
        assert.ok(!f.dock.stopLines().includes('homeclaim'), 'the stock stop is unchanged');
        assert.ok(!f.dock.startScript().includes('--claim-at-start'));
        f.dock.noteWake();
        await f.dock.keepHomeClaim({running: true, pid: 2252, claim: null});
        assert.deepEqual(f.tv.requests, []);
        assert.ok(!('homeClaim' in (await f.dock.status())));
        f.done();
    }
    console.log('PASS dock home claim: claimed at start, kept with the running launcher, renewed after a wake, bounded, off with the launcher, stock unchanged');
})().catch(e => { console.error(e); process.exit(1); });
