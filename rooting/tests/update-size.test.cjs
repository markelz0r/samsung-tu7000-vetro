'use strict';
// Each published version writes its own apply script, which must fit the root agent's 64 KiB (see ../update-size.cjs):
// - from 0.7.0 (cumulative: a TV left on 0.7.0 goes straight to whatever is published), fails before a commit pushes it over;
// - from 0.5.0 the bundle must be refused at the check (payload/net6) rather than fail half way;
// - the updater of this tree (0.7.1 and later) fits every file of the package changed, and a full MAX_FILES bundle.
const assert = require('assert').strict;
const { measure, refused, current, LIMIT } = require('../update-size.cjs');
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
// This package-only TU7000 fork is installed as a signed WGT. Keep the cumulative 0.7.0
// guard active and prove its intentional refusal: the legacy apply script is over the root
// agent's 64 KiB command limit, so this tree must never be published as a 0.7.0 self-update.
from070.forEach(r => assert.ok(r.bytes >= LIMIT, 'the package-only fork unexpectedly fits the legacy 0.7.0 update: ' + r.bytes + ' bytes for ' + r.changed + ' changed files'));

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

console.log('PASS update guards: legacy 0.7.0 self-update intentionally refused (' + from070.map(r => r.changed + ' files, ' + r.bytes + ' bytes').join('; ') +
    '); from 0.5.0 refused at the check (' + from050[0] + '); this updater, all ' + whole.files + ' files changed: ' + whole.bytes + ' bytes (Go back ' + whole.rollbackBytes + '), 300 files of ' +
    avg + ' characters on average: ' + full.bytes + ' bytes (Go back ' + full.rollbackBytes + ')');
