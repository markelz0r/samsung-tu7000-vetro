'use strict';
// The native dock runtime is chosen when the app package is built. The stock package keeps the
// original host and paths; VETRO_TIZEN55=1 selects the TU7000/Tizen 5.5 standalone host profile.
var TIZEN_55 = false;

var STOCK_SHARE = '/opt/usr/home/owner/share';
var STOCK_RUN = '/home/owner';
var TIZEN_SHARE = '/opt/usr/apps/vetrotvapp/shared/vetro';
var STOCK = {
    name: 'stock',
    home: STOCK_RUN,
    runtimeDir: STOCK_RUN,
    share: STOCK_SHARE,
    pidFile: STOCK_RUN + '/tvlauncher.pid',
    fifo: STOCK_RUN + '/tvlauncher.fifo',
    claimFile: STOCK_RUN + '/tvlauncher.homeclaim',
    logFile: STOCK_RUN + '/tvlauncher.log',
    host: '/usr/bin/dotnet',
    helperHost: null,
    absoluteDll: false,
    aulAppId: null,
    // The service's own settings files: only the service reads them.
    dockState: STOCK_SHARE + '/vetro-dock.json',
    tunerState: STOCK_SHARE + '/vetro-tuner.json',
    homeCode: 63,
    homeToken: null,
    // The launcher's reader hears Home (63) on the bridge's forwarding copy: Home is claimed at the first press, as upstream.
    claimAtStart: false,
    // The launcher opening by itself when the TV is switched on (the TU7000 fork's --open-at-power-on); stock keeps upstream's showAtPowerOn.
    powerOnWatch: false,
    // Samsung's interface sounds in the launcher (the TU7000 fork's --nav-sounds and --open-sounds).
    uiSounds: false,
    // Self-update from Vetro's published bundles (main.js, updater.js).
    upstreamUpdates: true
};
// dotnet-launcher drops the owner's private-home capabilities. The root-made, service-writable
// share holds both its runtime files and the generated catalogs. The launcher's reader answers the
// remote's own Home (63), as on stock. Code 188 is Info on the TU7000 remote: held back by Vetro's input
// bridge while the launcher runs and sent to it as `toggle` (volume-keys.js withTokens, main.js), a second
// way to open the dock that does not replace Home.
var TIZEN55 = {
    name: 'tizen55',
    tizen55: true,
    home: TIZEN_SHARE,
    runtimeDir: TIZEN_SHARE,
    share: TIZEN_SHARE,
    // The TU7000's Boost path codec can return /usr/... for a slashless /opt/usr directory.
    // Keep an explicit slash after these directories wherever the Samsung host canonicalizes a DLL.
    runtimeDir: TIZEN_SHARE,
    helperDll: '/opt/share/vetro/SamsungTvRemoteInputAgent.dll',
    pidFile: TIZEN_SHARE + '/tvlauncher.pid',
    fifo: TIZEN_SHARE + '/tvlauncher.fifo',
    claimFile: TIZEN_SHARE + '/tvlauncher.homeclaim',
    logFile: TIZEN_SHARE + '/tvlauncher.log',
    // The service's own settings (the launcher's and the tuner's switches) live in the owner's share, beside the Remapper's, which a
    // package install leaves alone: it recreates the package's shared/ folder empty. Their own names keep them apart from a stock
    // build's files there. The launcher's lists and pictures stay in TIZEN_SHARE, the one folder it can read, and the lists are built
    // again when they are missing. A file an earlier build left in TIZEN_SHARE is carried over once (state-move.js).
    dockState: STOCK_SHARE + '/vetro-dock-tizen55.json',
    tunerState: STOCK_SHARE + '/vetro-tuner-tizen55.json',
    host: '/usr/bin/dotnet-launcher --standalone',
    helperHost: '/usr/bin/dotnet-launcher --standalone',
    absoluteDll: true,
    aulAppId: 'vetrotvapp',
    homeCode: 63,
    homeToken: '188',
    // The launcher claims Home at start (--claim-at-start) instead of after a first press its reader answered, and the service keeps the
    // claim with the running launcher (dock.js keepHomeClaim): a launcher started again (the TV ends it at power-off) must not leave the
    // first Home presses to Samsung's Home, and the standalone host's reader is not relied on to make the claim.
    claimAtStart: true,
    // The launcher opens by itself when the TV is switched on, from standby or from cold (--open-at-power-on, the dock's PowerOnWatch). The
    // launcher usually lives through a standby, so it watches for the power-on itself; a start the service makes for a power-on says so
    // (--powered-on). A switch on the dashboard (openAtPowerOn, on by default) turns it off.
    powerOnWatch: true,
    // The launcher plays Samsung's own interface sounds from the firmware (/usr/share/feedback/sound/operation) through its keysound
    // call, as Samsung Home does with Sound Feedback on: --nav-sounds for moving, choosing and going back (navigationSounds, on by
    // default), --open-sounds for Home opening and closing it (openCloseSounds, off by default). Two switches on the dashboard.
    uiSounds: true,
    // This build is a fork: a bundle signed with Vetro's release key would put upstream's service, launcher and dashboard over the
    // TU7000 ones (this profile, the Home claim, the volume route). It carries no update key, so the dashboard's update check is off and
    // /update/apply refuses; it is updated with Apps2Samsung, like a first install.
    upstreamUpdates: false
};

module.exports = {tizen55: TIZEN_55, profile: TIZEN_55 ? TIZEN55 : STOCK};
