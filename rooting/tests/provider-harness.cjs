'use strict';
const fs = require('fs'); const path = require('path'); const vm = require('vm');
module.exports = function loadProvider(root) {
    const dependencies = {
        fs: {readFileSync: function () {return '';}},
        './root-preflight.js': {checkTarget: () => Promise.resolve({runtime: '3.1', source: 'detected'})},
        './root-agent.js': {RootAgentServer: function () {this.start = function () {}; this.close = function () {};}},
        // The queue is opt-in, so stock harnesses never touch the real tvroot.
        './tiz0wn-agent.js': {Tiz0wnQueueAgent: function (opts) {
            this.start = function (cb) {if (cb) cb(0);}; this.close = function () {}; this.reconnect = function () {};
            this.log = []; this.channel = {hmac: false, authentication: 'DAC 0777 queue'};
            this.onConnect = opts.onConnect; this.onClose = opts.onClose;
        }},
        // Keep the status test offline: a real listener would bind a port and
        // hold the event loop open after the assertions.
        './sdb-tunnel.js': {TunnelServer: function () {
            this.start = function (cb) { if (cb) cb(null, 26201); };
            this.close = function () {};
        }}
    };
    const context = vm.createContext({module: {exports: {}},
        require: name => Object.prototype.hasOwnProperty.call(dependencies, name) ? dependencies[name]
            : name[0] === '.' ? require(path.join(root, 'service', name)) : require(name),
        __dirname: path.join(root,'service'), Buffer, process, console, setTimeout, clearTimeout});
    vm.runInContext(fs.readFileSync(path.join(root,'service/platform.js'),'utf8'),context);
    return {context: context, provider: context.module.exports};
};
