'use strict';
// The service's own settings on the TU7000 live where a package install does not reach (dock-runtime.js dockState, tunerState), and
// what an earlier build kept in the launcher's share is carried over once (state-move.js). Stock keeps its files where they were.
const assert = require('assert').strict;
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const build = require('../build.cjs');
const stateMove = require('../service/state-move.js');

const serviceDir = path.join(__dirname, '..', 'service');
const runtimePath = path.join(serviceDir, 'dock-runtime.js');
const runtimeSource = () => build.collectFiles().find(file => decodeURIComponent(file.uri) === 'service/dock-runtime.js').data.toString();
const stockSource = runtimeSource();
process.env.VETRO_TIZEN55 = '1';
let tizenSource;
try { tizenSource = runtimeSource(); } finally { delete process.env.VETRO_TIZEN55; }

function load(source) {
    delete require.cache[runtimePath];
    const context = {module: {exports: {}}};
    vm.runInNewContext(source, context);
    require.cache[runtimePath] = context.module;
    ['dock.js', 'tuner.js', 'key-routing.js', 'volume-keys.js', 'dock-catalog.js'].forEach(name => { delete require.cache[path.join(serviceDir, name)]; });
    return {runtime: context.module.exports.profile, Dock: require('../service/dock.js').Dock, Tuner: require('../service/tuner.js').Tuner};
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vetro-state-move-'));
const at = (file, seconds) => fs.utimesSync(file, seconds, seconds);
const T0 = 1797000000;
try {
    // carryOver on its own.
    {
        const from = path.join(tmp, 'old.json'), to = path.join(tmp, 'new.json');
        assert.equal(stateMove.carryOver(fs, from, to), 'none', 'nothing in the old place');
        assert.ok(!fs.existsSync(to));

        fs.writeFileSync(from, '{"enabled":true,"volumePill":true}'); at(from, T0);
        assert.equal(stateMove.carryOver(fs, from, to), 'copied', 'the new place has nothing: the old settings come over');
        assert.equal(fs.readFileSync(to, 'utf8'), '{"enabled":true,"volumePill":true}');
        assert.ok(fs.existsSync(from), 'the old file stays for an earlier build');
        assert.ok(!fs.existsSync(to + '.tmp'), 'written whole, no temporary file left');
        assert.equal(stateMove.carryOver(fs, from, to), 'kept', 'once over, the next start leaves it');

        fs.writeFileSync(to, '{"enabled":false}'); at(to, T0 + 100);
        assert.equal(stateMove.carryOver(fs, from, to), 'kept', 'a setting changed in the new place is not undone by the old file');
        assert.equal(fs.readFileSync(to, 'utf8'), '{"enabled":false}');

        fs.writeFileSync(from, '{"enabled":true,"clock":"24"}'); at(from, T0 + 200);
        assert.equal(stateMove.carryOver(fs, from, to), 'copied', 'an earlier build ran again and changed a setting: it comes over');
        assert.equal(JSON.parse(fs.readFileSync(to, 'utf8')).clock, '24');
        at(to, T0 + 200);   // the copy is dated now; back to the old file's time, so the next old files below are newer

        fs.writeFileSync(from, '{"enabled":tr'); at(from, T0 + 300);
        assert.equal(stateMove.carryOver(fs, from, to), 'skipped', 'a file cut short is not carried over');
        fs.writeFileSync(from, '[1,2]'); at(from, T0 + 300);
        assert.equal(stateMove.carryOver(fs, from, to), 'skipped', 'nor one that is not a settings object');
        assert.equal(JSON.parse(fs.readFileSync(to, 'utf8')).clock, '24', 'and the new place keeps what it had');

        fs.writeFileSync(from, '{"enabled":true}'); at(from, T0 + 400);
        const blocked = path.join(tmp, 'no-such-folder', 'new.json');
        assert.ok(/^failed: /.test(stateMove.carryOver(fs, from, blocked)), 'a copy that cannot be written is reported, not thrown');
    }

    // The TU7000 profile: both settings files in the owner's share, under their own names, carried over from the launcher's share.
    let m = load(tizenSource);
    assert.equal(m.runtime.dockState, '/opt/usr/home/owner/share/vetro-dock-tizen55.json');
    assert.equal(m.runtime.tunerState, '/opt/usr/home/owner/share/vetro-tuner-tizen55.json');
    [m.runtime.dockState, m.runtime.tunerState].forEach(file => {
        assert.equal(path.posix.dirname(file), '/opt/usr/home/owner/share', 'not in the package\'s shared/ folder, which an install empties');
        assert.ok(path.posix.basename(file).startsWith('vetro-'), 'Remove Vetro (restore.js) still clears it with the owner share\'s vetro-* files');
        assert.notEqual(path.posix.basename(file), 'vetro-dock.json', 'not a stock build\'s own file name');
    });
    let dock = new m.Dock({execute: () => Promise.resolve({exit_code: 0})});
    assert.equal(dock.stateFile, m.runtime.dockState);
    let tuner = new m.Tuner({execute: () => Promise.resolve({exit_code: 0})});
    assert.equal(tuner.stateFile, m.runtime.tunerState);
    assert.ok(dock.appsFile.startsWith('/opt/usr/apps/vetrotvapp/shared/vetro/'), 'the launcher\'s lists stay where it can read them');
    assert.ok(tuner.featuresFile.startsWith('/opt/usr/apps/vetrotvapp/shared/vetro/'), 'and so does the tuner\'s features file');

    // A Dock and a Tuner find the earlier build's settings at their first start, and write only the new place after that.
    {
        const oldDock = path.join(tmp, 'shared-vetro-dock.json'), newDock = path.join(tmp, 'owner-vetro-dock-tizen55.json');
        fs.writeFileSync(oldDock, JSON.stringify({enabled: true, volumePill: true, volumeEdge: 'right', clock: '24'})); at(oldDock, T0);
        dock = new m.Dock({execute: () => Promise.resolve({exit_code: 0}), stateFile: newDock, oldStateFile: oldDock});
        assert.equal(dock.stateMoved, 'copied');
        const s = dock.readState();
        assert.equal(s.enabled, true, 'the launcher stays on');
        assert.equal(s.volumePill, true); assert.equal(s.volumeEdge, 'right'); assert.equal(s.clock, '24');
        dock.patchState({clock: '12'});
        assert.equal(JSON.parse(fs.readFileSync(newDock, 'utf8')).clock, '12', 'a change is saved in the new place');
        assert.equal(JSON.parse(fs.readFileSync(oldDock, 'utf8')).clock, '24', 'the old file is not written any more');
        at(newDock, T0 + 10);
        assert.equal(new m.Dock({execute: () => Promise.resolve({exit_code: 0}), stateFile: newDock, oldStateFile: oldDock}).stateMoved, 'kept',
            'the next start keeps the new place');

        const oldTuner = path.join(tmp, 'shared-vetro-tuner.json'), newTuner = path.join(tmp, 'owner-vetro-tuner-tizen55.json');
        fs.writeFileSync(oldTuner, JSON.stringify({enabled: true, since: 1700000000000})); at(oldTuner, T0);
        tuner = new m.Tuner({execute: () => Promise.resolve({exit_code: 0}), stateFile: newTuner, oldStateFile: oldTuner});
        assert.equal(tuner.stateMoved, 'copied');
        assert.deepEqual(tuner.readState(), {enabled: true, since: 1700000000000});

        // After a package install the launcher's share is empty: nothing to carry over, and the settings in the owner's share are read.
        fs.rmSync(oldDock);
        dock = new m.Dock({execute: () => Promise.resolve({exit_code: 0}), stateFile: newDock, oldStateFile: oldDock});
        assert.equal(dock.stateMoved, 'none');
        assert.equal(dock.readState().enabled, true, 'the launcher is still on after an install');
        assert.equal(dock.readState().clock, '12');
    }

    // A Dock or Tuner given its own state file (the tests, a caller that knows) carries nothing over unless it is told where from.
    dock = new m.Dock({execute: () => Promise.resolve({exit_code: 0}), stateFile: path.join(tmp, 'other.json')});
    assert.equal(dock.stateMoved, null);

    // Stock: the files stay where they were, and nothing is carried over.
    m = load(stockSource);
    assert.equal(m.runtime.dockState, '/opt/usr/home/owner/share/vetro-dock.json');
    assert.equal(m.runtime.tunerState, '/opt/usr/home/owner/share/vetro-tuner.json');
    dock = new m.Dock({execute: () => Promise.resolve({exit_code: 0})});
    tuner = new m.Tuner({execute: () => Promise.resolve({exit_code: 0})});
    assert.equal(dock.stateFile, '/opt/usr/home/owner/share/vetro-dock.json');
    assert.equal(tuner.stateFile, '/opt/usr/home/owner/share/vetro-tuner.json');
    assert.equal(dock.stateMoved, null, 'stock has no earlier place');
    assert.equal(tuner.stateMoved, null);
} finally {
    load(stockSource);
    fs.rmSync(tmp, {recursive: true, force: true});
}
console.log('PASS state move: TU7000 settings outside the package\'s shared folder, carried over once from it, stock unchanged');
