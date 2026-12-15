'use strict';

// Direct adapter for tiz0wn's existing root shell queue. There is deliberately
// no socket, child_process or RSA here: Node 4.4 writes <job>.tmp and renames it
// to <job>.sh; the already privileged agent publishes <job>.txt then <job>.done.
// The inbox is 0777. This is DAC trust, not an HMAC-authenticated channel.
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var ROOT = '/opt/usr/share/tvroot';
var MAX_PENDING = 32;
var MAX_RESULT_BYTES = 8 * 1024 * 1024;
var GRACE_MS = 5000;
var LATE_MAX_MS = 30000;
var MIN_COMMAND_TIMEOUT_MS = 100;
var MAX_COMMAND_TIMEOUT_MS = 120000;
var HEALTH_COMMAND = "printf 'VETRO-ID\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' " +
    '"$$" "$(id -u)" "$(id -ur)" "$(id -g)" "$(id -gr)" ' +
    '"$(sed -n \'s/^CapEff:[[:space:]]*//p\' /proc/self/status)" ' +
    '"$(cat /proc/self/attr/current 2>/dev/null)"';

function coded(message, code) { var e = new Error(message); e.code = code; return e; }
function integer(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
function remove(fsImpl, file) { try { fsImpl.unlinkSync(file); } catch (e) {} }

// The first line and last end marker are authoritative. Output may contain
// lookalike markers, and may not end in a newline before the agent's end marker.
function parseResult(name, text, marker) {
    var pin = /^rc=(-?[0-9]+) utc=[^\r\n]+\n$/.exec(marker);
    var firstNewline = text.indexOf('\n');
    if (!pin || firstNewline < 0) throw new Error('invalid tiz0wn result pin or start frame');
    var start = text.slice(0, firstNewline);
    if (!new RegExp('^<<<TIZ0WN ' + name + ' start uptime=(?:[0-9]+|unknown) uid=(?:[0-9]+|unknown)$').test(start)) {
        throw new Error('invalid tiz0wn start frame');
    }
    var prefix = '<<<TIZ0WN ' + name + ' end rc=';
    var endAt = text.lastIndexOf(prefix);
    var end = endAt < 0 ? '' : text.slice(endAt);
    var match = /^<<<TIZ0WN [A-Za-z0-9_-]+ end rc=(-?[0-9]+)(?: ([a-z]+))?\n$/.exec(end);
    if (!match || end.slice(0, prefix.length) !== prefix || match[1] !== pin[1]) {
        throw new Error('invalid tiz0wn end frame');
    }
    var exitCode = parseInt(pin[1], 10);
    return {
        exit_code: exitCode,
        // tiz0wn has no separate timeout boolean. 124 is its timeout(1) status;
        // an interrupted result is explicit in the end frame.
        timed_out: exitCode === 124 || match[2] === 'interrupted',
        stdout: text.slice(firstNewline + 1, endAt),
        stderr: ''
    };
}

function parseIdentity(output) {
    var m = /^VETRO-ID\t([1-9][0-9]*)\t(0)\t(0)\t(0)\t(0)\t([0-9A-Fa-f]+)\t([^\n]*)\n?$/.exec(output);
    if (!m) throw new Error('tiz0wn health response is not uid/euid/gid/egid 0 with CapEff and SMACK');
    return {pid: parseInt(m[1], 10), uid: 0, euid: 0, gid: 0, egid: 0, cap_eff: m[6], smack: m[7]};
}

function Tiz0wnQueueAgent(opts) {
    opts = opts || {};
    this.fs = opts.fs || fs;
    this.root = opts.root || ROOT;
    this.inbox = path.join(this.root, 'cmd', 'in');
    this.outbox = path.join(this.root, 'cmd', 'out');
    this.onConnect = opts.onConnect;
    this.onClose = opts.onClose;
    this.pollMs = opts.pollMs || 250;
    this.graceMs = opts.graceMs || GRACE_MS;
    this.lateMaxMs = opts.lateMaxMs || LATE_MAX_MS;
    this.healthTimeoutMs = opts.healthTimeoutMs || 10000;
    this.healthCommand = opts.healthCommand || HEALTH_COMMAND;
    this.log = [];
    this.channel = {lateAnswers: 0, lateMaxMs: 0, busyRefusals: 0, drops: [], hmac: false, authentication: 'DAC 0777 queue'};
    this._session = crypto.randomBytes(12).toString('hex');
    this._sequence = 0;
    this._running = false;
    this._connecting = false;
    this._conn = null;
    this._current = null;
    this._queue = [];
    this._pollTimer = null;
}

Tiz0wnQueueAgent.prototype.note = function (what) {
    this.log.push({at: Date.now(), what: String(what)});
    if (this.log.length > 20) this.log.shift();
};
Tiz0wnQueueAgent.prototype.listeningPort = function () { return 0; };
Tiz0wnQueueAgent.prototype.start = function (cb) {
    if (this._running) return;
    this._running = true;
    if (cb) cb(0);
    this.reconnect();
};
Tiz0wnQueueAgent.prototype.reconnect = function () {
    var self = this;
    if (!this._running || this._conn || this._connecting) return;
    this._connecting = true;
    this._submit(this.healthCommand, this.healthTimeoutMs, true).then(function (result) {
        if (!self._running || !self._connecting) return;
        var identity;
        try { identity = parseIdentity(result.stdout); } catch (e) { self._drop(e); return; }
        self._connecting = false;
        self._conn = new Tiz0wnConnection(self, identity);
        if (self.onConnect) self.onConnect(self._conn);
    }, function () { /* _drop reports every submission/timeout failure */ });
};

Tiz0wnQueueAgent.prototype.execute = function (command, timeoutMs) {
    if (!this._conn) return Promise.reject(coded('no root agent connected', 'no-root-agent'));
    return this._submit(command, timeoutMs, false);
};
Tiz0wnQueueAgent.prototype._submit = function (command, timeoutMs, health) {
    var self = this;
    timeoutMs = timeoutMs == null ? 30000 : timeoutMs;
    if (typeof command !== 'string' || !command.trim() || Buffer.byteLength(command) > 65536) {
        return Promise.reject(new Error('invalid or oversized command'));
    }
    if (!integer(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_COMMAND_TIMEOUT_MS) {
        return Promise.reject(new Error('invalid command timeout'));
    }
    if (timeoutMs < MIN_COMMAND_TIMEOUT_MS) timeoutMs = MIN_COMMAND_TIMEOUT_MS;
    if (this._queue.length + (this._current ? 1 : 0) >= MAX_PENDING) {
        this.channel.busyRefusals++;
        return Promise.reject(coded('root agent busy', 'agent-busy'));
    }
    return new Promise(function (resolve, reject) {
        var job = {name: 'vetro-' + self._session + '-' + (++self._sequence), command: command,
            timeoutMs: timeoutMs, health: health, resolve: resolve, reject: reject,
            timer: null, lateAt: 0, settled: false};
        job.timer = setTimeout(function () {
            var i = self._queue.indexOf(job);
            if (i < 0) return;
            self._queue.splice(i, 1);
            self.channel.busyRefusals++;
            self._settle(job, null, coded('root agent busy: an earlier command has not answered yet', 'agent-busy'));
        }, timeoutMs + self.graceMs);
        self._queue.push(job);
        self._pump();
    });
};
Tiz0wnQueueAgent.prototype._settle = function (job, result, error) {
    if (job.settled) return;
    job.settled = true;
    if (error) job.reject(error); else job.resolve(result);
};
Tiz0wnQueueAgent.prototype._schedulePoll = function () {
    var self = this;
    if (this._pollTimer || !this._current) return;
    this._pollTimer = setTimeout(function () { self._pollTimer = null; self._poll(); }, this.pollMs);
};
Tiz0wnQueueAgent.prototype._pump = function () {
    var self = this;
    if (this._current || !this._queue.length || !this._running) return;
    var job = this._current = this._queue.shift();
    clearTimeout(job.timer);
    var tmp = path.join(this.inbox, job.name + '.tmp');
    try {
        this.fs.writeFileSync(tmp, job.command, {mode: 384});
        this.fs.renameSync(tmp, path.join(this.inbox, job.name + '.sh'));
    } catch (e) {
        remove(this.fs, tmp);
        this._drop(e);
        return;
    }
    job.timer = setTimeout(function () {
        if (self._current !== job) return;
        job.lateAt = Date.now();
        self._settle(job, null, coded('root agent execute timeout; command outcome unknown', 'command-timeout'));
        job.timer = setTimeout(function () {
            if (self._current === job) self._drop(coded('tiz0wn result did not arrive', 'command-timeout'));
        }, self.lateMaxMs);
    }, job.timeoutMs + this.graceMs);
    this._schedulePoll();
};
Tiz0wnQueueAgent.prototype._poll = function () {
    if (!this._current) return;
    var job = this._current;
    var base = path.join(this.outbox, job.name);
    try {
        var doneStat = this.fs.statSync(base + '.done');
        if (doneStat.size > 256) throw new Error('oversized tiz0wn result pin');
        var resultStat = this.fs.statSync(base + '.txt');
        if (resultStat.size > MAX_RESULT_BYTES) throw new Error('oversized tiz0wn result');
        var marker = this.fs.readFileSync(base + '.done', 'utf8');
        var text = this.fs.readFileSync(base + '.txt', 'utf8');
        var result = parseResult(job.name, text, marker);
        this._finish(job, result);
    } catch (e) {
        if (e.code === 'ENOENT') { this._schedulePoll(); return; }
        this._drop(e);
    }
};
Tiz0wnQueueAgent.prototype._finish = function (job, result) {
    clearTimeout(job.timer);
    if (this._current === job) this._current = null;
    if (job.lateAt) {
        this.channel.lateAnswers++;
        this.channel.lateMaxMs = Math.max(this.channel.lateMaxMs, Date.now() - job.lateAt);
    } else this._settle(job, result);
    remove(this.fs, path.join(this.outbox, job.name + '.txt'));
    remove(this.fs, path.join(this.outbox, job.name + '.done'));
    this._pump();
};
Tiz0wnQueueAgent.prototype._drop = function (error, force) {
    if (!this._running && !force) return;
    var self = this;
    var wasActive = this._conn || this._connecting;
    if (this._pollTimer) { clearTimeout(this._pollTimer); this._pollTimer = null; }
    var current = this._current, queue = this._queue;
    this._current = null;
    this._queue = [];
    this._connecting = false;
    if (this._conn && this._conn._socket) this._conn._socket.destroyed = true;
    this._conn = null;
    if (current) { clearTimeout(current.timer); this._settle(current, null, error); }
    queue.forEach(function (job) { clearTimeout(job.timer); job.reject(error); });
    this.channel.drops.push({at: Date.now(), reason: String(error.code || error.message || error), timeoutMs: current ? current.timeoutMs : null});
    if (this.channel.drops.length > 6) this.channel.drops.shift();
    this.note('queue disconnected: ' + (error.message || error));
    if (wasActive && this.onClose) this.onClose(error);
    // onClose is the platform's reconnect hook once start() has completed. A
    // malformed/stale health answer can also arrive synchronously inside start(),
    // or before any connection existed, so the queue must not depend on onClose
    // alone. The direct call is harmless if the hook already reconnected; start
    // it on the next turn after _connecting was cleared above.
    if (this._running && !this._conn && !this._connecting) {
        setTimeout(function () { self.reconnect(); }, 0);
    }
};
Tiz0wnQueueAgent.prototype.close = function () {
    var conn = this._conn;
    this._running = false;
    // close() marks the agent stopped before settling its work, so _drop must be
    // forced here; otherwise its normal running guard leaves the current job,
    // queued callers and their timers alive after a deliberate stop.
    this._drop(coded('root agent server closed', 'no-root-agent'), true);
    if (conn && conn._socket) conn._socket.destroyed = true;
};

function Tiz0wnConnection(agent, identity) {
    var self = this;
    this.identity = identity;
    this._agent = agent;
    this._socket = {destroyed: false, destroy: function () { agent._drop(coded('root agent disconnected', 'no-root-agent')); }};
    this.execute = function (command, timeoutMs) {
        if (self._socket.destroyed) return Promise.reject(coded('root agent disconnected', 'no-root-agent'));
        return agent._submit(command, timeoutMs, false);
    };
}

module.exports = {Tiz0wnQueueAgent: Tiz0wnQueueAgent, parseResult: parseResult, parseIdentity: parseIdentity,
    HEALTH_COMMAND: HEALTH_COMMAND, MAX_PENDING: MAX_PENDING, MAX_COMMAND_TIMEOUT_MS: MAX_COMMAND_TIMEOUT_MS};
