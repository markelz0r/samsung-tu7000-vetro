'use strict';
// Each published version writes its own apply script, which must fit the root agent's 64 KiB (see ../update-size.cjs):
// - from 0.7.0 (cumulative: a TV left on 0.7.0 goes straight to whatever is published): measured and reported, not pinned, as the
//   TU7000 fork publishes no self-update (release.test.cjs, which also tests that the release tool refuses a bundle over it);
// - from 0.5.0 the bundle must be refused at the check (payload/net6) rather than fail half way;
// - the updater of this tree (0.7.1 and later) fits every file of the package changed, and a full MAX_FILES bundle.
const assert = require('assert').strict;
const { measure, refused, current } = require('../update-size.cjs');
const { collectIntegration } = require('../build.cjs');

process.env.VETRO_SOURCE_REVISION = '0'.repeat(40);
// The ordinary release reaches 0.7.0's size constraint without TU7000-only aliases. Also cover the
// profile's compact native/t55 files and its omitted unchanged net6 payload (release.cjs buildBundle).
process.env.VETRO_TIZEN55 = '1';
const files = collectIntegration().map(f => ({ name: decodeURIComponent(f.uri), data: Buffer.from(f.data) }));
const baseline = require('./fixtures/update-from-070/installed.json').variants.fb83fd0.files;
const crypto = require('crypto');
const stableNet6 = name => name.startsWith('payload/net6/') && name !== 'payload/net6/SamsungTvRootAgent.dll' &&
    baseline[name] === crypto.createHash('sha256').update(files.find(f => f.name === name).data).digest('hex');
const updaterFiles = files.filter(f => !stableNet6(f.name));
const from070 = measure(updaterFiles, '0.7.0');
// The TU7000 fork is installed with Apps2Samsung and publishes no self-update (upstreamUpdates: false in app/service/dock-runtime.js), so
// the room this tree leaves in 0.7.0's 64 KiB script is reported, not pinned either way. It also depends on the checkout's line ends: with
// LF, as CI builds it, the script fits (59856 bytes for 73 files on 2026-12-15); a Windows checkout with core.autocrlf goes over.
from070.forEach(r => assert.ok(r.changed > 0 && r.bytes > 0, 'the 0.7.0 apply script is measured: ' + JSON.stringify(r)));

const from050 = refused(files, '0.5.0');
assert.ok(from050.some(n => /^payload\/net6\//.test(n)), 'a TV on 0.5.0 must refuse the bundle at the check (payload/net6), not fail while applying it');

const whole = current(files);
assert.ok(whole.margin > 0, 'with every file changed this updater writes ' + whole.bytes + ' bytes (Go back ' + whole.rollbackBytes + ')');
// A full bundle (MAX_FILES = 300) whose names are the shipped ones, each made 4 characters longer to tell them apart.
const shipped = files.map(f => f.name).filter(n => /^(?:service|native|payload)\//.test(n));
const many = [];
for (let i = 0; i < 300; i++) { const n = shipped[i % shipped.length]; many.push({ name: n.replace(/(\.[a-z]+)?$/, '-' + String(i).padStart(3, '0') + '$1'), data: Buffer.from('f' + i) }); }
const full = current(many);
const avg = Math.round(many.reduce((t, f) => t + f.name.length, 0) / many.length);
assert.ok(full.margin > 0, 'a 300-file bundle needs ' + full.bytes + ' bytes (Go back ' + full.rollbackBytes + ')');

console.log('PASS update guards: from 0.7.0, not pinned (' + from070.map(r => r.changed + ' files, ' + r.bytes + ' bytes, margin ' + r.margin).join('; ') +
    '); from 0.5.0 refused at the check (' + from050[0] + '); this updater, all ' + whole.files + ' files changed: ' + whole.bytes + ' bytes (Go back ' + whole.rollbackBytes + '), 300 files of ' +
    avg + ' characters on average: ' + full.bytes + ' bytes (Go back ' + full.rollbackBytes + ')');
