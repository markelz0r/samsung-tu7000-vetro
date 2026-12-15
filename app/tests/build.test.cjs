'use strict';
const assert = require('assert').strict;
const build = require('../build.cjs');
const info = require('../service/package-info.js');
const previousProfile = process.env.VETRO_TIZEN55;
delete process.env.VETRO_TIZEN55;
const files = build.collectFiles(); const names = files.map(file => decodeURIComponent(file.uri));
assert.ok(names.includes('service/platform.js'));
for (const [name, source] of [['LICENSE','../../LICENSE'], ['THIRD_PARTY_NOTICES.md','../../THIRD_PARTY_NOTICES.md'], ['notices/LICENSE-phosphor.txt','../../dock/tools/glyphs/LICENSE-phosphor.txt']]) {
    assert.ok(files.find(f=>decodeURIComponent(f.uri)===name).data.equals(require('fs').readFileSync(require('path').join(__dirname,source))), 'full notice packaged: '+name);
}
const dockRes = names.filter(name => name.startsWith('native/dock/res/'));
['chev_down', 'chev_up', 'chev_left', 'chev_right', 'dock_bg', 'dock_glow', 'dock_glow_pill', 'dock_ring', 'glass_tile', 'shadow', 'icons/settings', 'icons/samsunghome', 'icons/livetv', 'icons/in-tv'].forEach(
    base => assert.ok(dockRes.includes('native/dock/res/' + base + '.png'), 'dock image packaged: ' + base));
assert.ok(dockRes.includes('native/dock/res/inputs.tsv'));
assert.ok(dockRes.every(name => /\.(png|tsv)$/.test(name)), 'only images and the inputs list are packaged from dock/res');
assert.ok(!names.some(name => name.startsWith('native/t55/') || name.startsWith('native/tizen55/')), 'stock leaves TU7000-specific runtime files out of the update budget');
// The tuner ships its own glass pictures and the two files of the build, never Samsung's TV client DLL.
const tunerRes = names.filter(name => name.startsWith('native/tuner/res/'));
['veil_corner', 'progress', 'bar', 'hatch'].forEach(base => assert.ok(tunerRes.includes('native/tuner/res/' + base + '.png'), 'tuner image packaged: ' + base));
// The osd 123's material is the same file for the launcher and the tuner: shipped once, in native/dock/res, where the tuner also looks.
['pill_bg', 'pill_rim', 'pill_cap'].forEach(base => {
    assert.ok(!tunerRes.includes('native/tuner/res/' + base + '.png') && dockRes.includes('native/dock/res/' + base + '.png'), 'shipped once, with the launcher: ' + base);
    const read = dir => require('fs').readFileSync(require('path').join(__dirname, '../..', dir, 'res', base + '.png'));
    assert.ok(read('tuner').equals(read('dock')), 'the same picture: ' + base);
});
['dock_bg', 'ring', 'shadow', 'solid'].forEach(base => assert.ok(!tunerRes.includes('native/tuner/res/' + base + '.png'), 'the old card material is no longer packaged: ' + base));
assert.ok(tunerRes.every(name => /\.png$/.test(name)), 'only images are packaged from tuner/res');
assert.ok(!names.some(name => /Tizen\.TV\.Broadcast\.TVService/i.test(name)), "Samsung's TV client is never packaged");
assert.deepEqual(names.filter(name => !name.startsWith('native/dock/res/') && !name.startsWith('native/tuner/res/')).sort(), [
    'LICENSE', 'THIRD_PARTY_NOTICES.md', 'notices/LICENSE-phosphor.txt',
    'config.xml', 'icon.png', 'index.html', 'native/TvState.dll', 'native/TvState.runtimeconfig.json', 'service/tv-state.js', 'service/volume-keys.js', 'service/key-routing.js', 'service/input-sources.js',
    'native/dock/tvlauncher-dotnet.dll', 'native/dock/tvlauncher-dotnet.runtimeconfig.json', 'native/dock/tvlauncher-dotnet.deps.json', 'service/dock.js', 'service/dock-catalog.js', 'service/dock-runtime.js',
    'native/tuner/vetro-tuner.dll', 'native/tuner/vetro-tuner.runtimeconfig.json', 'service/tuner.js', 'service/plugin-tuner.js', 'service/tuner-page.js', 'service/vetro-ui.js', 'service/osd-page.js',
    'service/auth.js', 'service/build-info.js', 'service/blocklist.js', 'service/exec-error.js', 'service/factory-apps.js', 'service/device-info.js', 'service/component-facts.js', 'service/about-photo.js','service/app-catalog.js', 'service/app-facts.js', 'service/app-groups.js','service/app-registry.js', 'service/atomic-file.js', 'service/state-move.js', 'service/dashboard.js', 'service/physical-input.js', 'service/presence.js', 'service/apps.js', 'service/component-actions.js','service/control.js',     'service/debloat.js', 'service/diagnostic-report.js', 'service/hbbtv.js','service/home-order.js','service/home-cleanup.js','service/registry-version.js','service/local-dns.js','service/menu-settings.js','service/main.js',
    'service/mqtt-bridge.js', 'service/mqtt.js', 'service/compat.js', 'service/package-info.js', 'service/performance-mode.js',
    'service/platform.js',
    'service/plugin-host.js',
    'service/plugin-launcher.js', 'service/disabled-ledger.js', 'service/restore.js',
    'service/updater.js', 'service/update-key.js', 'service/plugin-key.js', 'service/plugin-keys.js',
    'service/privacy.js', 'service/probe.js', 'service/quick-settings.js', 'service/quick-uninstall.js', 'service/quick-wins.js', 'service/keep-removed.js', 'service/leftovers.js', 'service/remap.js', 'service/remap-gestures.js', 'service/remote-icons.js',
    'service/samsung-remote.js', 'service/screen-controls.js', 'service/screen-status.js', 'service/service-metadata.js', 'service/settings.js', 'service/settings-backup.js', 'service/stale-service.js', 'service/system-monitor.js','service/tv-settings.js','service/tvstore-onboot.js'
].sort());
// A service file that requires a sibling the package does not carry crashes the whole service on the TV at start.
files.filter(file => /^service\/[^/]+\.js$/.test(decodeURIComponent(file.uri))).forEach(file => {
    const owner = decodeURIComponent(file.uri), text = file.data.toString(), pattern = /require\('\.\/([^']+)'\)/g;
    let match;
    while ((match = pattern.exec(text))) assert.ok(names.includes('service/' + match[1]), owner + ' requires ./' + match[1] + ', which is not in the package');
});
const metadata = files.find(file => decodeURIComponent(file.uri) === 'service/build-info.js').data.toString();
const context = {module: {exports: {}}};
require('vm').runInNewContext(metadata, context);
assert.equal(context.module.exports.version, require('../package.json').version);
assert.ok(context.module.exports.sourceRevision === null || /^[a-f0-9]{40}$/.test(context.module.exports.sourceRevision));
assert.ok(context.module.exports.sourceDirty === null || typeof context.module.exports.sourceDirty === 'boolean');
const platform = files.find(file => decodeURIComponent(file.uri) === 'service/platform.js').data.toString();
assert.ok(platform.includes('app-only'));
// The port is fixed at build time: the default package is untouched, a chosen port reaches the widget's access origin,
// the probe page and the service, and a port the package already uses is refused.
const text = (list, name) => list.find(file => decodeURIComponent(file.uri) === name).data.toString();
// The package's own version (config.xml) is what the TV and Apps2Samsung see; the TV page compares it with the service's. A release
// that bumps one and not the other shows up as "Version differs" (an older service) or as no update in the installer.
assert.equal(/<widget\b[^>]*\sversion="([^"]+)"/.exec(text(files, 'config.xml'))[1], require('../package.json').version, 'config.xml, package.json and build-info.js carry the same version');
assert.ok(text(files, 'config.xml').includes('http://127.0.0.1:8099"'));
assert.ok(text(files, 'index.html').includes("var BASE = 'http://127.0.0.1:8099'"));
assert.ok(!('port' in context.module.exports), 'the default build records no port');
process.env.VETRO_PORT = '9123';
try {
    const custom = build.collectFiles();
    assert.ok(text(custom, 'config.xml').includes('<access origin="http://127.0.0.1:9123" subdomains="false"/>'));
    assert.ok(text(custom, 'config.xml').includes('ws://127.0.0.1:8001'), 'other ports in config.xml are left alone');
    assert.ok(!/8099/.test(text(custom, 'config.xml') + text(custom, 'index.html')), 'no leftover default port in the widget');
    assert.ok(text(custom, 'index.html').includes("var BASE = 'http://127.0.0.1:9123'"));
    const customInfo = {module: {exports: {}}};
    require('vm').runInNewContext(text(custom, 'service/build-info.js'), customInfo);
    assert.equal(customInfo.module.exports.port, 9123);
    ['80', '70000', '8001', '8002', 'abc', '9000.5', '-9000'].forEach(bad => {
        process.env.VETRO_PORT = bad;
        assert.throws(() => build.collectFiles(), /VETRO_PORT/, 'refused: ' + bad);
    });
} finally { delete process.env.VETRO_PORT; }
// The default is byte-for-byte the stock runtime module. Only the explicit TU7000/Tizen 5.5
// build injects its profile; unrelated build metadata and the other service files stay unchanged.
const vm = require('vm');
function runtimeOf(list) {
    const context = {module: {exports: {}}};
    vm.runInNewContext(text(list, 'service/dock-runtime.js'), context);
    return context.module.exports;
}
const stockRuntime = runtimeOf(files);
assert.equal(stockRuntime.tizen55, false);
assert.equal(stockRuntime.profile.homeCode, 63);
assert.equal(stockRuntime.profile.homeToken, null);
assert.equal(stockRuntime.profile.dockState, '/opt/usr/home/owner/share/vetro-dock.json', 'stock keeps its settings where they were');
assert.equal(stockRuntime.profile.tunerState, '/opt/usr/home/owner/share/vetro-tuner.json');
assert.equal(runtimeOf(build.collectFiles()).tizen55, false, 'VETRO_PORT alone does not select Tizen 5.5');
process.env.VETRO_TIZEN55 = '1';
try {
    const tizenFiles = build.collectFiles(), tizenNames = tizenFiles.map(f => decodeURIComponent(f.uri));
    ['native/t55/TS.dll', 'native/t55/TvState.runtimeconfig.json', 'native/t55/RM.dll', 'native/t55/CI.dll'].forEach(name => {
        assert.ok(tizenNames.includes(name), 'TU7000 runtime file packaged only in its own build: ' + name);
    });
    const profile = runtimeOf(tizenFiles).profile;
    assert.equal(profile.name, 'tizen55');
    assert.equal(profile.tizen55, true, 'the plugin applies the TU7000 SMACK rules');
    assert.equal(profile.host, '/usr/bin/dotnet-launcher --standalone');
    assert.equal(profile.helperHost, '/usr/bin/dotnet-launcher --standalone');
    assert.equal(profile.absoluteDll, true);
    assert.equal(profile.aulAppId, 'vetrotvapp', 'the package identity used by the TU7000 signed host');
    assert.equal(profile.homeCode, 63, 'the launcher answers the remote\'s own Home, not Info');
    assert.equal(profile.homeToken, '188');
    assert.equal(profile.home, '/opt/usr/apps/vetrotvapp/shared/vetro');
    assert.equal(profile.share, '/opt/usr/apps/vetrotvapp/shared/vetro');
    assert.equal(profile.pidFile, '/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.pid');
    assert.equal(profile.fifo, '/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.fifo');
    assert.equal(profile.claimFile, '/opt/usr/apps/vetrotvapp/shared/vetro/tvlauncher.homeclaim');
    assert.equal(profile.dockState, '/opt/usr/home/owner/share/vetro-dock-tizen55.json', 'TU7000 settings outside the package\'s shared folder');
    assert.equal(profile.tunerState, '/opt/usr/home/owner/share/vetro-tuner-tizen55.json');
    assert.equal(tizenFiles.find(f => decodeURIComponent(f.uri) === 'service/dock.js').data.toString(), text(files, 'service/dock.js'), 'the dock code itself is shared');
    assert.ok(text(tizenFiles, 'service/main.js').includes('home:live'), 'a live launcher intercepts Info even with volume and 123 off');
    assert.ok(!text(files, 'service/main.js').includes('home:live'), 'stock main.js is unchanged');
    const unchanged = tizenFiles.filter(f => !['service/main.js', 'service/dock-runtime.js', 'service/build-info.js'].includes(decodeURIComponent(f.uri)) && !decodeURIComponent(f.uri).startsWith('native/t55/'));
    unchanged.forEach(f => assert.ok(f.data.equals(files.find(x => x.uri === f.uri).data), 'only the profile and main are injected: ' + f.uri));
} finally { delete process.env.VETRO_TIZEN55; }
['0', ''].forEach(value => {
    process.env.VETRO_TIZEN55 = value;
    assert.equal(runtimeOf(build.collectFiles()).tizen55, false);
    delete process.env.VETRO_TIZEN55;
});
process.env.VETRO_TIZEN55 = 'yes';
try { assert.throws(() => build.collectFiles(), /VETRO_TIZEN55/); } finally { delete process.env.VETRO_TIZEN55; }
assert.equal(runtimeOf(build.collectFiles()).tizen55, false, 'the ordinary build remains stock after a profile build');

info.fromBuffer(build.zip(files)).then(result => {
    assert.equal(result.packageId,'vetrotvapp'); console.log('PASS standalone package: app adapter only, valid WGT manifest and explicit Tizen 5.5 dock runtime profile');
}).catch(error => {console.error(error);process.exitCode=1;});
