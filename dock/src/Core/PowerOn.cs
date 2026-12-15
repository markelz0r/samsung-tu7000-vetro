using System;
using System.Globalization;

namespace Launcher.Core
{
    /// <summary>
    /// --open-at-power-on (the TU7000 fork): the dock opens by itself when the TV is switched on, from standby or from cold.
    ///
    /// The launcher usually lives through a standby: the TV freezes it with everything else and thaws it at the wake. What says the
    /// TV has been off:
    ///   - deviced's power state, memory/pm/state (1 on, 2 dimmed, 3 screen off, 4 standby, 5 sleep), read once a tick. An off state
    ///     seen before the freeze is enough;
    ///   - the wall clock against the monotonic one. The TU7000's kernel (4.1) does not add the time spent asleep to CLOCK_BOOTTIME
    ///     (its offset in /proc/timer_list stays 0) and the monotonic clock stops, but the TV sets its wall clock again after the wake,
    ///     so CLOCK_REALTIME - CLOCK_MONOTONIC jumps by about the time the TV was off. That catches a freeze that came too soon after
    ///     the power key for a tick to see the off state.
    /// A launcher started for a power-on (--powered-on: the service's start after a boot, or right after it saw a wake) counts as one too.
    ///
    /// Once one of these is seen the dock opens at the first moment the screen has been on for <see cref="SettleSeconds"/>, so the
    /// TV's own picture comes first; a TV that wakes with its screen off (a standby task) opens nothing until the screen comes on.
    /// One opening per power-on. A power state the launcher cannot read counts as "on": then only the clock and the start say when.
    /// Pure: the times and the state are handed in, so the decisions are tested.
    /// </summary>
    internal sealed class PowerOnWatch
    {
        public const string StateKey = "memory/pm/state";
        /// <summary>How often the power state and the clocks are read.</summary>
        public const double TickSeconds = 1.0;
        /// <summary>How long the screen must have been on before the dock opens.</summary>
        public const double SettleSeconds = 1.5;
        /// <summary>A jump of the wall clock against the monotonic one at least this large is a standby (time corrections are far smaller).</summary>
        public const double SleepJumpSeconds = 10.0;

        private bool _armed;
        private double _offset = double.NaN;   // wall - monotonic at the last tick
        private double _onSince = double.NaN;  // monotonic time the screen was first seen on since the TV was armed
        private int _lastState = int.MinValue;

        public PowerOnWatch(bool poweredOn)
        {
            _armed = poweredOn;
            if (poweredOn) Note = "started for a power-on: the dock opens once the screen is on";
        }

        /// <summary>A power-on was seen and the dock has not opened for it yet.</summary>
        public bool Armed { get { return _armed; } }

        /// <summary>What the last tick (or the start) found worth a log line; null when nothing changed.</summary>
        public string Note { get; private set; }

        public static bool IsOn(int state) { return state == 1 || state == 2; }
        public static bool IsOff(int state) { return state == 3 || state == 4 || state == 5; }

        /// <summary>
        /// One look. <paramref name="state"/>: memory/pm/state, any other value when it could not be read. <paramref name="wallMinusMonotonic"/>:
        /// CLOCK_REALTIME - CLOCK_MONOTONIC in seconds. <paramref name="now"/>: the monotonic clock in seconds. True when the dock opens now.
        /// </summary>
        public bool Tick(int state, double wallMinusMonotonic, double now)
        {
            Note = null;
            if (!double.IsNaN(_offset) && Math.Abs(wallMinusMonotonic - _offset) >= SleepJumpSeconds)
            {
                Note = "the wall clock moved " + Seconds(wallMinusMonotonic - _offset) + " s against the monotonic one: the TV was in standby";
                _armed = true;
                _onSince = double.NaN;
            }
            _offset = wallMinusMonotonic;

            bool known = IsOn(state) || IsOff(state);
            if (state != _lastState && (_lastState != int.MinValue || !IsOn(state)))
                Note = Join(Note, known ? "power state " + state + (IsOff(state) ? " (screen off)" : " (screen on)") : "power state unreadable (" + state + ")");
            _lastState = state;

            if (IsOff(state))
            {
                _armed = true;
                _onSince = double.NaN;
                return false;
            }
            if (!_armed) return false;
            if (double.IsNaN(_onSince)) _onSince = now;
            if (now - _onSince < SettleSeconds) return false;
            _armed = false;
            _onSince = double.NaN;
            Note = Join(Note, "the TV was switched on: the dock opens");
            return true;
        }

        private static string Join(string a, string b) { return a == null ? b : a + "; " + b; }
        private static string Seconds(double s) { return Math.Round(s).ToString(CultureInfo.InvariantCulture); }
    }
}
