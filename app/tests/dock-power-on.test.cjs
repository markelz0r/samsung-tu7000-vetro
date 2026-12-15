'use strict';
// Open at power-on on the TU7000 profile (runtime.powerOnWatch): the launcher is started with --open-at-power-on while the dashboard's
// switch is on (the default), and the supervision's start of a launcher that is not running adds --powered-on when it is made for a
// power-on: in the boot window of the service run that came up with the TV, or right after a wake it saw. The switch is a start argument,
// so a running launcher is restarted, and a failed restart puts the old choice back. Stock is unchanged.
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

// A TV whose launcher runs or not (tv.running); a start script makes it run. Every start script is in tv.starts.
function fixture(dockModule, state, times) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vetro-poweron-'));
    const dir = path.join(tmp, 'dock');
    fs.mkdirSync(path.join(dir, 'res'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'tvlauncher-dotnet.dll'), 'x');
    fs.writeFileSync(path.join(dir, 'res', 'glass_tile.png'), 'x');
    const stateFile = path.join(tmp, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify(Object.assign({enabled: true}, state || {})));
    const appsFile = path.join(tmp, 'apps.tsv'), allAppsFile = path.join(tmp, 'allapps.tsv');
    fs.writeFileSync(appsFile, 'x');      // saved lists: the quick start after a boot or a crash uses them
    fs.writeFileSync(allAppsFile, 'x');
    const tv = {running: true, pid: 2252, starts: [], clock: 1000000, uptime: (times && times.uptime) || 5000};
    const execute = async function (cmd) {
        const script = unwrap(cmd);
        if (script.includes('systemd-run')) { tv.starts.push(script); tv.running = true; tv.pid++; return {exit_code: 0, stdout: 'started\n'}; }
        if (script.includes('echo "dock=')) {
            const dock = 'dock=' + (tv.running ? tv.pid : ''), claim = 'claim=' + (tv.running ? tv.pid : '');
            if (script.includes('echo "log:"')) return {exit_code: 0, stdout: dock + '\nhome=0\n' + claim + '\nlog:\n'};
            return {exit_code: 0, stdout: dock + '\n' + claim + '\n'};
        }
        return {exit_code: 0, stdout: ''};   // the other boot-time chores (Samsung's idle Home, the picture mode): nothing to do here
    };
    const dock = new dockModule.Dock({execute: execute, dir: dir, stateFile: stateFile, appsFile: appsFile,
        inputsFile: path.join(tmp, 'inputs.tsv'), allAppsFile: allAppsFile,
        sleep: async ms => { tv.clock += ms; }, now: () => tv.clock, uptime: () => tv.uptime,
        serviceStart: times && times.serviceStart !== undefined ? times.serviceStart : 1000});
    dock.refreshCatalogLater = () => Promise.resolve();   // the Home row is not read in these checks
    const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return {dock, tv, readState, done: () => fs.rmSync(tmp, {recursive: true, force: true})};
}

const OPEN = ' --open-at-power-on';

(async function () {
    let dockModule = loadDock(tizenSource);
    try {
        // The start arguments: on by default, --powered-on only for a start made for a power-on, nothing with the switch off or in custom mode.
        let f = fixture(dockModule);
        assert.ok(f.dock.startScript().includes(OPEN + ' '), 'on by default');
        assert.ok(!f.dock.startScript().includes('--powered-on'), 'an ordinary start is not a power-on');
        assert.ok(f.dock.startScript(true).includes(OPEN + ' --powered-on '), 'a start for a power-on says so');
        assert.equal((await f.dock.status()).openAtPowerOn, true, 'the status gives the switch to the dashboard');
        f.done();

        f = fixture(dockModule, {openAtPowerOn: false});
        assert.ok(!f.dock.startScript(true).includes('--open-at-power-on') && !f.dock.startScript(true).includes('--powered-on'), 'switched off: no watch');
        assert.equal((await f.dock.status()).openAtPowerOn, false);
        f.done();

        f = fixture(dockModule, {customApp: 'com.example.home'});
        assert.ok(!f.dock.startScript(true).includes('--open-at-power-on'), 'the custom launcher mode never opens the dock');
        f.done();

        // The switch: saved, and a running launcher is restarted with the new arguments.
        f = fixture(dockModule);
        let restarts = 0;
        f.dock.refreshOr = function (undo) { restarts++; this.undo = undo; return this.status(); };
        let st = await f.dock.setOpenAtPowerOn(false);
        assert.equal(st.openAtPowerOn, false);
        assert.equal(f.readState().openAtPowerOn, false, 'saved');
        assert.equal(restarts, 1, 'a start argument: the launcher is restarted');
        assert.ok(!f.dock.startScript().includes('--open-at-power-on'), 'the restart starts it without the watch');
        f.dock.undo();
        assert.equal(f.readState().openAtPowerOn, true, 'a failed restart puts the old choice back');
        st = await f.dock.setOpenAtPowerOn(true);
        assert.equal(restarts, 1, 'no change, no restart');
        await assert.rejects(f.dock.setOpenAtPowerOn('yes'), /Invalid value/);
        f.done();

        f = fixture(dockModule, {enabled: false});
        f.dock.refreshOr = () => { throw new Error('a launcher that is off is not started'); };
        assert.equal((await f.dock.setOpenAtPowerOn(false)).openAtPowerOn, false, 'with the launcher off it is only saved');
        f.done();

        // When a start is made for a power-on: the boot window of the service run that came up with the TV...
        f = fixture(dockModule, null, {uptime: 90, serviceStart: 20});
        assert.equal(f.dock.powerOnStart(), true, 'the start after a boot');
        f.done();
        // ...not a later run of the service (an update, a crash) or a later moment...
        f = fixture(dockModule, null, {uptime: 200, serviceStart: 150});
        assert.equal(f.dock.powerOnStart(), true, 'a service run that came up with the TV, still in the boot window');
        f.done();
        f = fixture(dockModule, null, {uptime: 5000, serviceStart: 1000});
        assert.equal(f.dock.powerOnStart(), false, 'a restart while the TV is on is not a power-on');
        // ...and right after a wake the supervision saw, for two minutes.
        f.dock.noteWake();
        assert.equal(f.dock.powerOnStart(), true, 'the start after a wake');
        f.tv.clock += 119000;
        assert.equal(f.dock.powerOnStart(), true);
        f.tv.clock += 2000;
        assert.equal(f.dock.powerOnStart(), false, 'two minutes later it is not');
        f.done();

        // The supervision: a launcher the TV ended at power-off is started again after the wake with --powered-on...
        f = fixture(dockModule, null, {uptime: 5000, serviceStart: 1000});
        assert.equal(await f.dock.supervise(true), 'running');
        f.tv.running = false;
        f.tv.clock += 3 * 3600 * 1000;   // the standby: a gap in the supervision is a wake
        assert.equal(await f.dock.supervise(true), 'started');
        assert.equal(f.tv.starts.length, 1);
        assert.ok(f.tv.starts[0].includes(OPEN + ' --powered-on '), 'the start after a wake is a power-on');
        // ...and after a crash while the TV is on, without it (rounds 10 s apart: a longer gap would be a wake).
        for (let i = 0; i < 15; i++) { f.tv.clock += 10000; assert.equal(await f.dock.supervise(true), 'running'); }
        f.tv.running = false;
        f.tv.clock += 10000;
        assert.equal(await f.dock.supervise(true), 'started');
        assert.ok(f.tv.starts[1].includes(OPEN + ' ') && !f.tv.starts[1].includes('--powered-on'), 'a crash restart opens nothing');
        f.done();
    } finally {
        dockModule = loadDock(stockSource);
    }

    // Stock: no watch, no switch in the status, the setter refuses, no start is a power-on.
    {
        const f = fixture(dockModule, null, {uptime: 90, serviceStart: 20});
        assert.ok(!f.dock.startScript(true).includes('--open-at-power-on') && !f.dock.startScript(true).includes('--powered-on'), 'the stock start is unchanged');
        assert.ok(!('openAtPowerOn' in (await f.dock.status())));
        await assert.rejects(f.dock.setOpenAtPowerOn(false), /not available/);
        assert.equal(f.dock.powerOnStart(), false);
        f.done();
    }
    // The dashboard: the switch in Launcher > Settings > Vetro launcher, drawn only where the status gives it, and its request.
    const dashHtml = require('../service/dashboard.js')();
    assert.ok(dashHtml.includes("(typeof d.openAtPowerOn==='boolean'?optItem('open-at-power-on','Open at power-on',"), 'the switch, only where the launcher has it');
    assert.ok(dashHtml.includes("if(x.dataset.dockPowerOn!=null)return setDock('openAtPowerOn',"), 'it sends the openAtPowerOn action');
    console.log('PASS dock open at power-on: on by default, --powered-on for the start after a boot or a wake, a switch that restarts the launcher, stock unchanged');
})().catch(e => { console.error(e); process.exit(1); });
