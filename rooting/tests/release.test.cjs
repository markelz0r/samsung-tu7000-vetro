'use strict';
// The release tool builds a bundle that a TV accepts, and keeps the Samsung package files out of it.
const assert = require('assert').strict;
const crypto = require('crypto');
const updater = require('../../app/service/updater.js');
const { buildBundle, checkReach } = require('../release.cjs');

const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const privatePem = keys.privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
const built = buildBundle(privatePem);
const parsed = updater.verifyBundle(built.raw, publicPem);
const names = Object.keys(parsed.manifest.files);

assert.equal(parsed.manifest.version, require('../../app/package.json').version);
assert.ok(names.includes('service/platform.js') && names.includes('service/root-agent.js'), 'the root adapter ships with updates');
assert.ok(names.includes('service/updater.js') && names.includes('payload/SamsungTvRootAgent.dll'));
assert.ok(names.every(n => !/\.cs$/.test(n)), 'no C# source: the TV runs the built DLL');
// Each TV checks the bundle with the updater it runs (the published ones are in fixtures/): 0.7.0 accepts it, payload/net6
// included; 0.5.0 refuses it at the check, before it writes anything, because it takes no subfolder of payload/ (#226).
assert.ok(names.includes('payload/net6/SamsungTvRootAgent.dll'), 'payload/net6 ships with updates since 0.7.1');
const v070 = require('./fixtures/update-from-070/updater.js'), v050 = require('./fixtures/update-from-050/updater.js');
assert.equal(v070.verifyBundle(built.raw, publicPem).manifest.version, parsed.manifest.version, 'a TV on 0.7.0 accepts the bundle');
assert.throws(() => v050.verifyBundle(built.raw, publicPem), /^Error: Path not allowed in an update: payload\/net6\//, 'a TV on 0.5.0 refuses it at the check');
// The TU7000 fork publishes no self-update (upstreamUpdates: false in app/service/dock-runtime.js; docs/TU7000-VETRO.md, Updates), so
// whether this tree still fits the 64 KiB script a TV on 0.7.0 writes is no property of the fork, and it is not pinned either way. It
// also depends on the checkout: built with LF line ends, as CI builds it, 68 files differ from 0.7.0 and the script fits (57196 bytes,
// 2026-12-15); a Windows checkout with core.autocrlf gives index.html, the .json, .tsv and LICENSE files CRLF, 79 differ and it does not.
// The guard itself stays tested: on this tree checkReach reports both versions or refuses for 0.7.0's size, never anything else, and a
// bundle in which every file differs from 0.7.0 is refused.
const SIZE_REFUSAL = /^A TV on 0\.7\.0 could not apply this bundle: \d+ files, \d+ bytes \(limit 65536\)/;
let reach = null;
try { reach = checkReach(built.raw, publicPem); } catch (e) { assert.match(e.message, SIZE_REFUSAL); }
if (reach) {
    assert.match(reach[0], /^from 0\.7\.0: \d+ files differ/);
    assert.match(reach[1], /^from 0\.5\.0: refused when checked/);
}
// The bundle again with each file's data changed by edit, signed as buildBundle signs it.
function resign(raw, edit) {
    const outer = JSON.parse(raw), manifest = JSON.parse(outer.manifest), files = {};
    Object.keys(outer.files).forEach(name => {
        const data = edit(Buffer.from(outer.files[name], 'base64'));
        manifest.files[name] = { sha256: crypto.createHash('sha256').update(data).digest('hex'), size: data.length };
        files[name] = data.toString('base64');
    });
    const text = JSON.stringify(manifest);
    return JSON.stringify(Object.assign(outer, { manifest: text, signature: crypto.sign('RSA-SHA256', Buffer.from(text), privatePem).toString('base64'), files }));
}
const everyFileChanged = resign(built.raw, data => Buffer.concat([data, Buffer.from('\n')]));
assert.equal(v070.verifyBundle(everyFileChanged, publicPem).manifest.version, parsed.manifest.version, 'a TV on 0.7.0 accepts it at the check');
assert.throws(() => checkReach(everyFileChanged, publicPem), e => SIZE_REFUSAL.test(e.message), 'the release tool refuses a bundle a TV on 0.7.0 could not apply');
assert.ok(!names.includes('config.xml') && names.every(n => !/signature|\.p12|\.cer/.test(n)), 'nothing of the Samsung package or certificates');
assert.throws(() => updater.verifyBundle(built.raw, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' })), /not signed/);
console.log('PASS release tool: signed bundle verifies, root adapter and payload/net6 included, config.xml and certificates excluded; ' +
    (reach ? reach.join('; ') : 'from 0.7.0: refused by the 64 KiB guard in this checkout') + '; a bundle with every file changed is refused by the 64 KiB guard');
