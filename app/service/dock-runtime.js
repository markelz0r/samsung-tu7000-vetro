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
    homeCode: 63,
    homeToken: null
};
// dotnet-launcher drops the owner's private-home capabilities. The root-made, service-writable
// share holds both its runtime files and the generated catalogs. Code 188 is Info on the older
// TU7000 remote; it must be held back by Vetro's input bridge (volume-keys.js withTokens).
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
    host: '/usr/bin/dotnet-launcher --standalone',
    helperHost: '/usr/bin/dotnet-launcher --standalone',
    absoluteDll: true,
    aulAppId: 'vetrotvapp',
    homeCode: 188,
    homeToken: '188'
};

module.exports = {tizen55: TIZEN_55, profile: TIZEN_55 ? TIZEN55 : STOCK};
