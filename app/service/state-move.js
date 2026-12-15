'use strict';
// A settings file the service keeps in a new place: what an earlier build saved in the old place is carried over once.
// The TU7000 profile kept the launcher's and the tuner's settings in the launcher's share, the package's own shared/ folder, which a
// package install recreates empty (an Apps2Samsung install, 2026-12-15: the launcher came back switched off). They now live in the
// owner's share (dock-runtime.js dockState, tunerState), and this runs when the service starts.
var atomicFile = require('./atomic-file.js');

function changedAt(fs, file) {
    try { return +fs.statSync(file).mtime; } catch (e) { return null; }   // Node 4: no mtimeMs
}

// Copies `from` over `to` when `from` holds a settings object and is newer than `to`, or `to` is missing: an install of this build over
// one that wrote the old place, or a build that went back to the earlier one, changed a setting there and came forward again. The old
// file is left in place, so an earlier build still finds its settings. Never throws; `to` is written whole or not at all.
// Answers what happened: 'none' (nothing in the old place), 'kept' (the new place is as new or newer), 'skipped' (the old file is not a
// settings object), 'copied', or 'failed: <reason>'.
function carryOver(fs, from, to) {
    var fromAt = changedAt(fs, from);
    if (fromAt === null) return 'none';
    var toAt = changedAt(fs, to);
    if (toAt !== null && toAt >= fromAt) return 'kept';
    var text;
    try {
        text = fs.readFileSync(from, 'utf8');
        var value = JSON.parse(text);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return 'skipped';
    } catch (e) { return e instanceof SyntaxError ? 'skipped' : 'failed: ' + e.message; }
    try { atomicFile.write(fs, to, text); } catch (e) { return 'failed: ' + e.message; }
    return 'copied';
}

module.exports = {carryOver: carryOver};
