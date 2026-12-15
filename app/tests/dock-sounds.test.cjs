'use strict';
// The launcher's sounds on the TU7000 profile (runtime.uiSounds): Samsung's own interface sounds from the firmware. Navigation sounds
// (--nav-sounds) are on by default, open and close sounds (--open-sounds) off; each has a switch on the dashboard. They are start
// arguments, so a running launcher is restarted, and a failed restart puts the old choice back. Stock is unchanged.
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

// A TV whose launcher runs; every start script is in tv.starts.
function fixture(dockModule, state) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vetro-sounds-'));
    const dir = path.join(tmp, 'dock');
    fs.mkdirSync(path.join(dir, 'res'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'tvlauncher-dotnet.dll'), 'x');
    fs.writeFileSync(path.join(dir, 'res', 'glass_tile.png'), 'x');
    const stateFile = path.join(tmp, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify(Object.assign({enabled: true}, state || {})));
    const appsFile = path.join(tmp, 'apps.tsv'), allAppsFile = path.join(tmp, 'allapps.tsv');
    fs.writeFileSync(appsFile, 'x');
    fs.writeFileSync(allAppsFile, 'x');
    const tv = {running: true, pid: 2252, starts: [], clock: 1000000};
    const execute = async function (cmd) {
        const script = unwrap(cmd);
        if (script.includes('systemd-run')) { tv.starts.push(script); tv.running = true; tv.pid++; return {exit_code: 0, stdout: 'started\n'}; }
        if (script.includes('echo "dock=')) {
            const dock = 'dock=' + (tv.running ? tv.pid : ''), claim = 'claim=' + (tv.running ? tv.pid : '');
            if (script.includes('echo "log:"')) return {exit_code: 0, stdout: dock + '\nhome=0\n' + claim + '\nlog:\n'};
            return {exit_code: 0, stdout: dock + '\n' + claim + '\n'};
        }
        return {exit_code: 0, stdout: ''};
    };
    const dock = new dockModule.Dock({execute: execute, dir: dir, stateFile: stateFile, appsFile: appsFile,
        inputsFile: path.join(tmp, 'inputs.tsv'), allAppsFile: allAppsFile,
        sleep: async ms => { tv.clock += ms; }, now: () => tv.clock, uptime: () => 5000, serviceStart: 1000});
    dock.refreshCatalogLater = () => Promise.resolve();
    const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return {dock, tv, readState, done: () => fs.rmSync(tmp, {recursive: true, force: true})};
}

const NAV = ' --nav-sounds', OPEN = ' --open-sounds';
const has = (script, arg) => script.includes(arg + ' ');

(async function () {
    let dockModule = loadDock(tizenSource);
    try {
        // The start arguments: navigation sounds on by default, open and close sounds off; none in custom mode.
        let f = fixture(dockModule);
        assert.ok(has(f.dock.startScript(), NAV), 'navigation sounds on by default');
        assert.ok(!has(f.dock.startScript(), OPEN), 'open and close sounds off by default');
        let st = await f.dock.status();
        assert.equal(st.navigationSounds, true, 'the status gives both switches to the dashboard');
        assert.equal(st.openCloseSounds, false);
        f.done();

        f = fixture(dockModule, {navigationSounds: false, openCloseSounds: true});
        assert.ok(!has(f.dock.startScript(), NAV) && has(f.dock.startScript(), OPEN), 'each switch is its own argument');
        f.done();

        f = fixture(dockModule, {openCloseSounds: true, customApp: 'com.example.home'});
        assert.ok(!has(f.dock.startScript(), NAV) && !has(f.dock.startScript(), OPEN), 'the custom launcher mode draws no dock and plays nothing');
        f.done();

        // The switches: saved, and a running launcher is restarted with the new arguments.
        f = fixture(dockModule);
        let restarts = 0;
        f.dock.refreshOr = function (undo) { restarts++; this.undo = undo; return this.status(); };
        st = await f.dock.setNavigationSounds(false);
        assert.equal(st.navigationSounds, false);
        assert.equal(f.readState().navigationSounds, false, 'saved');
        assert.equal(restarts, 1, 'a start argument: the launcher is restarted');
        assert.ok(!has(f.dock.startScript(), NAV), 'the restart starts it without the sounds');
        f.dock.undo();
        assert.equal(f.readState().navigationSounds, true, 'a failed restart puts the old choice back');
        st = await f.dock.setOpenCloseSounds(true);
        assert.equal(st.openCloseSounds, true);
        assert.equal(restarts, 2);
        assert.ok(has(f.dock.startScript(), OPEN) && has(f.dock.startScript(), NAV), 'both on');
        f.dock.undo();
        assert.equal(f.readState().openCloseSounds, false, 'its failed restart puts it back too, and leaves the other alone');
        assert.equal(f.readState().navigationSounds, true);
        await f.dock.setNavigationSounds(true);
        assert.equal(restarts, 2, 'no change, no restart');
        await assert.rejects(f.dock.setOpenCloseSounds('yes'), /Invalid value/);
        await assert.rejects(f.dock.setSounds('volume', true), /Unknown sounds/);
        f.done();

        f = fixture(dockModule, {enabled: false});
        f.dock.refreshOr = () => { throw new Error('a launcher that is off is not started'); };
        assert.equal((await f.dock.setOpenCloseSounds(true)).openCloseSounds, true, 'with the launcher off they are only saved');
        f.done();
    } finally {
        dockModule = loadDock(stockSource);
    }

    // Stock: no sounds, no switches in the status, the setters refuse.
    {
        const f = fixture(dockModule);
        assert.ok(!has(f.dock.startScript(), NAV) && !has(f.dock.startScript(), OPEN), 'the stock start is unchanged');
        const st = await f.dock.status();
        assert.ok(!('navigationSounds' in st) && !('openCloseSounds' in st));
        await assert.rejects(f.dock.setNavigationSounds(false), /no sounds/);
        await assert.rejects(f.dock.setOpenCloseSounds(true), /no sounds/);
        f.done();
    }
    // The dashboard: the switches in Launcher > Settings > Vetro launcher, drawn only where the status gives them, and their requests.
    const dashHtml = require('../service/dashboard.js')();
    assert.ok(dashHtml.includes("(typeof d.navigationSounds==='boolean'?optItem('navigation-sounds','Navigation sounds',"), 'the navigation switch, only where the launcher has it');
    assert.ok(dashHtml.includes("(typeof d.openCloseSounds==='boolean'?optItem('open-close-sounds','Open and close sounds',"), 'the open and close switch too');
    assert.ok(dashHtml.includes('data-dock-sounds="navigationSounds"') && dashHtml.includes('data-dock-sounds="openCloseSounds"'), 'each names its action');
    assert.ok(dashHtml.includes("if(x.dataset.dockSounds){var sn={navigationSounds:'Navigation sounds',openCloseSounds:'Open and close sounds'}[x.dataset.dockSounds];if(sn)return setDock(x.dataset.dockSounds,"), 'and sends it');
    console.log('PASS dock sounds: navigation sounds on and open and close sounds off by default, two switches that restart the launcher, stock unchanged');
})().catch(e => { console.error(e); process.exit(1); });
