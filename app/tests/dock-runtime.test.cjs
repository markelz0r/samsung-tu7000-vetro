'use strict';
// The TU7000/Tizen 5.5 profile is explicit and all its consumers use the same native runtime files.
// Load the generated package module in a clean cache so these checks do not change the stock tests.
const assert = require('assert').strict;
const path = require('path');
const vm = require('vm');
const fs = require('fs'), os = require('os'), child = require('child_process');
const build = require('../build.cjs');

const source = build.collectFiles().find(file => decodeURIComponent(file.uri) === 'service/dock-runtime.js').data.toString();
process.env.VETRO_TIZEN55 = '1';
let generated;
try { generated = build.collectFiles().find(file => decodeURIComponent(file.uri) === 'service/dock-runtime.js').data.toString(); }
finally { delete process.env.VETRO_TIZEN55; }
assert.equal(generated, source.replace('var TIZEN_55 = false;', 'var TIZEN_55 = true;'), 'build injection changes only the profile switch');

const modulePath = path.join(__dirname, '..', 'service', 'dock-runtime.js');
function load(files) {
    delete require.cache[modulePath];
    const context = {module: {exports: {}}};
    vm.runInNewContext(files, context);
    require.cache[modulePath] = context.module;
    return context.module.exports.profile;
}
function clearConsumers() {
    ['dock.js', 'key-routing.js', 'volume-keys.js'].forEach(name => { delete require.cache[path.join(__dirname, '..', 'service', name)]; });
}

load(source);
clearConsumers();
let dockModule = require('../service/dock.js'), keys = require('../service/key-routing.js'), volume = require('../service/volume-keys.js');
let dock = new dockModule.Dock({execute: () => Promise.resolve({exit_code: 0}), dir: '/opt/usr/apps/vetrotvapp/shared/res/service/native/dock'});
const stockStart = dock.startScript();
// The stock launcher command is exactly the old literal except for its generated catalog paths.
// Compare against HEAD in a checkout, otherwise check the preserved host and argument shape.
try {
    const original = child.execFileSync('git', ['show', 'HEAD:app/service/dock.js'], {cwd: path.join(__dirname, '..', '..'), encoding: 'utf8'});
    const originalRuntime = "'use strict';\nvar runtime = {share: '/opt/usr/home/owner/share', runtimeDir: '/home/owner', homeCode: 63, home: '/home/owner', aulAppId: null, absoluteDll: false, host: '/usr/bin/dotnet'};\n";
    const context = {module: {exports: {}}, Buffer: Buffer, process: process, require: name => name[0] === '.' ? require(path.join(__dirname, '..', 'service', name)) : require(name)};
    vm.runInNewContext(originalRuntime + original.replace("require('./dock-runtime.js').profile", 'runtime'), context);
    const originalDock = new context.module.exports.Dock({execute: dock.execute, dir: dock.dir});
    assert.equal(stockStart, originalDock.startScript(), 'stock startScript output is byte-for-byte unchanged');
} catch (e) { if (e.code !== 'ENOENT' && e.status !== 128 && !(e.cmd && e.message.includes('not a git repository'))) throw e; }
assert.ok(stockStart.split('\n').filter(line => line.includes('systemd-run'))[0].includes(' /usr/bin/dotnet tvlauncher-dotnet.dll '));
assert.ok(stockStart.includes('HOME=/home/owner XDG_RUNTIME_DIR=/run') && stockStart.includes('TVLAUNCHER_ENGINE=egl TVLAUNCHER_DIR=/home/owner'));
assert.ok(!stockStart.includes('AUL_APPID='));
assert.ok(stockStart.includes('/usr/bin/env HOME=/home/owner') && stockStart.includes('/usr/bin/dotnet tvlauncher-dotnet.dll'));
assert.ok(stockStart.includes('--home-code 63'));
assert.ok(!/\/usr\/bin\/dotnet '.*tvlauncher-dotnet\.dll'/.test(stockStart));
assert.equal(keys.DOCK_FIFO, '/home/owner/tvlauncher.fifo');
assert.equal(keys.DOCK_CLAIM, '/home/owner/tvlauncher.homeclaim');
assert.equal(volume.FIFO, '/home/owner/tvlauncher.fifo');
assert.equal(volume.withTokens([], {}).length, 0, 'stock adds no Home token');
assert.equal(load(source).upstreamUpdates, true, 'the stock build takes Vetro\'s published updates');

assert.equal(load(generated).upstreamUpdates, false, 'the TU7000 fork takes no upstream update bundle');
clearConsumers();
dockModule = require('../service/dock.js'); keys = require('../service/key-routing.js'); volume = require('../service/volume-keys.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vetro-tizen55-'));
dock = new dockModule.Dock({execute: () => Promise.resolve({exit_code: 0}), dir: '/opt/usr/apps/vetrotvapp/shared/res/service/native/dock',
    inputsFile: path.join(tmp, 'vetro-dock-inputs.tsv'), allAppsFile: path.join(tmp, 'vetro-dock-allapps.tsv')});
fs.writeFileSync(dock.inputsFile, '');
fs.writeFileSync(dock.allAppsFile, '');
try {
const start = dock.startScript();
assert.ok(start.includes('HOME=/opt/usr/apps/vetrotvapp/shared/vetro TMPDIR=/opt/usr/apps/vetrotvapp/shared/vetro XDG_RUNTIME_DIR=/run') && start.includes('TVLAUNCHER_ENGINE=egl TVLAUNCHER_DIR=/opt/usr/apps/vetrotvapp/shared/vetro'));
assert.ok(start.includes('systemd-run --unit=vetro-dock --property=WorkingDirectory='), 'systemd 231 spells service properties with --property');
const unitStart = start.split('\n').filter(line => line.includes('systemd-run'))[0];
assert.ok(!unitStart.includes('--collect') && !unitStart.includes(' -p '), 'systemd 231 has no --collect and -p is portable, not a property');
assert.ok(!start.includes('Restart=on-failure'), 'the TU7000 vendor systemd-run rejects the Restart property; supervision supplies recovery');
assert.ok(start.includes('AUL_APPID=vetrotvapp'), 'the package is the AUL identity used by the TU7000 report');
assert.ok(start.includes('nice -n -10 setsid nohup /usr/bin/dotnet-launcher --standalone'), 'detached fallback uses the same signed host');
assert.ok(start.includes('--home-code 63'), 'the launcher answers the remote\'s own Home (63), not Info');
assert.ok(start.includes(' --hidden --claim-home --claim-at-start'), 'the TU7000 launcher claims Home at start');
assert.ok(!stockStart.includes('--claim-at-start'), 'stock claims at the first Home press, as before');
assert.ok(start.includes('--apps \'/opt/usr/apps/vetrotvapp/shared/vetro/vetro-dock-apps.tsv\''));
assert.ok(start.includes('--inputs \'' + dock.inputsFile + '\''));
assert.ok(start.includes('--all-apps \'' + dock.allAppsFile + '\''));
assert.equal(dock.inputListPath(), dock.inputsFile);
assert.ok(start.includes('mkdir -p /opt/usr/apps/vetrotvapp/shared/vetro; chmod 0777 /opt/usr/apps/vetrotvapp/shared/vetro; chsmack -a \'*\' /opt/usr/apps/vetrotvapp/shared/vetro'));
assert.ok(start.includes('cat /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.pid'));
assert.ok(start.includes('rm -f /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.fifo'));
assert.equal(dock.stateFile, '/opt/usr/home/owner/share/vetro-dock-tizen55.json', 'the settings are kept where a package install does not reach');
assert.equal(dock.customAppsFile, '/opt/usr/apps/vetrotvapp/shared/vetro/vetro-dock-custom.tsv');
assert.equal(keys.DOCK_FIFO, '/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.fifo');
assert.equal(keys.DOCK_CLAIM, '/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.homeclaim');
assert.equal(volume.FIFO, '/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.fifo');
assert.ok(keys.homeCommand('/usr/bin/input_keyevent XF86Info').includes('cat /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.pid'));
assert.ok(keys.rescanCommand().includes('cat /opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.pid'));
assert.ok(keys.dockWordCommand('volup').includes('/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.fifo'));
assert.deepEqual(volume.withTokens([], {volume: true, home: true}), ['188', '66', '67', '68']);
assert.deepEqual(volume.withTokens([], {home: true}), ['188'], 'Home is intercepted with both optional panels off');
assert.deepEqual(volume.withTokens(['188'], {home: true}), ['188']);
assert.deepEqual(volume.withTokens([], {volume: true}), ['66', '67', '68'], 'a caller without the home flag gets no extra key');
assert.deepEqual(volume.withTokens([], {}), [], 'without an enabled bridge there is still no interception token');
assert.equal(volume.wants({code: 188, action: 'down', decision: 'blocked'}, {volume: false, pad: false}), false, 'Info is read by the dock, not handled as volume');
} finally { fs.rmSync(tmp, {recursive: true, force: true}); }

// Restore the stock profile for any suite that loads this one in the same process.
load(source); clearConsumers();
console.log('PASS dock runtime: stock unchanged, TU7000 host/AUL/absolute DLL/catalogs/Home 63 claimed at start and aligned pid, FIFO, claim paths');
