'use strict';
const assert = require('assert').strict;
const platform = require('../service/platform.js');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

function detected(environment) {
    const previous = process.env.VETRO_ROOT_BACKEND;
    if (environment === undefined) delete process.env.VETRO_ROOT_BACKEND;
    else process.env.VETRO_ROOT_BACKEND = environment;
    const context = vm.createContext({module: {exports: {}}, require: name => name[0] === '.' ? require(path.join(__dirname, '../service', name)) : require(name),
        __dirname: __dirname, Buffer, process, console, setTimeout, clearTimeout});
    context.fs = {readFileSync() { const error = new Error('ENOENT'); error.code = 'ENOENT'; throw error; }};
    try {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../service/platform.js'), 'utf8'), context);
        return JSON.parse(JSON.stringify(context.BACKEND_DETECTION));
    } finally {
        if (previous === undefined) delete process.env.VETRO_ROOT_BACKEND; else process.env.VETRO_ROOT_BACKEND = previous;
    }
}
assert.equal(detected(undefined).backend, 'sdb-archive', 'stock default remains unchanged');
assert.deepEqual(detected('tiz0wn-queue'), {backend: 'tiz0wn-queue', source: 'environment', platformVersion: null});
assert.equal(detected('vddebugmenu').backend, 'vddebugmenu');
assert.equal(detected('sdb-archive').backend, 'sdb-archive');

assert.equal(platform.backendForPlatformVersion('10'), 'vddebugmenu');
assert.equal(platform.backendForPlatformVersion('10.0.0'), 'vddebugmenu');
assert.equal(platform.backendForPlatformVersion('9.0'), 'sdb-archive');
assert.equal(platform.backendForPlatformVersion('6.5'), 'sdb-archive');
assert.equal(platform.backendForPlatformVersion('Tizen10/TV'), null);
assert.equal(platform.backendForPlatformVersion(''), null);

const release = 'Tizen10/TV 10.0.0 (arm)\nVERSION = 10.0.0\nCODENAME = TTEN\nBUILD_ID=T-PTMFDEUC-0100-REL-202609171320\n';
assert.equal(platform.parseReleasePlatformVersion(release), '10.0.0');
assert.equal(platform.backendForPlatformVersion(platform.parseReleasePlatformVersion(release)), 'vddebugmenu');
assert.equal(platform.parseReleasePlatformVersion('Tizen 9.0\nVERSION = 9.0.0\n'), '9.0.0');
assert.equal(platform.payloadRuntimeForPlatform('10.0.0'), '6.0');
assert.equal(platform.payloadRuntimeForPlatform('10'), '6.0');
assert.equal(platform.payloadRuntimeForPlatform('9.0'), '6.0');
assert.equal(platform.payloadRuntimeForPlatform('6.5'), '3.1');
assert.equal(platform.payloadRuntimeForPlatform('5.5'), '3.1');
assert.equal(platform.payloadRuntimeForPlatform(''), null);
assert.equal(platform.payloadRuntimeForPlatform('Tizen10/TV'), null);

assert.equal(platform.archiveGateRefused('###############.NET Development is not supproted on the connected device model#################'), true);
assert.equal(platform.archiveGateRefused('[SECURE_LOG] this model is not supported for .net dev'), true);
assert.equal(platform.archiveGateRefused('ok'), false);
assert.equal(platform.archiveGateRefused(''), false);
assert.equal(platform.archiveGateRefused(null), false);

console.log('PASS backend selection: Tizen 10 vddebugmenu, older versions legacy, payload net6 from Tizen 9, .NET gate detector');
