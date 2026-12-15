using System;
using System.IO;
using Launcher.Core;

namespace Launcher.Tests
{
    // --open-at-power-on (the TU7000 fork): when PowerOnWatch opens the dock, and how the launcher wires it.
    internal static class PowerOnTests
    {
        private const double Offset = 1797359079.0;   // the TU7000's wall clock minus its monotonic one, read on 2026-12-15

        private static string LauncherSource()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "src", "Program.cs"))) dir = dir.Parent;
            T.True(dir != null, "the launcher's source is next to the tests");
            return dir == null ? "" : File.ReadAllText(Path.Combine(dir.FullName, "src", "Program.cs")).Replace("\r\n", "\n");
        }

        /// <summary>Ticks once a second from <paramref name="from"/> for <paramref name="seconds"/>; the number of openings.</summary>
        private static int Run(PowerOnWatch w, int state, double offset, ref double now, int seconds)
        {
            int opened = 0;
            for (int i = 0; i < seconds; i++) { now += 1.0; if (w.Tick(state, offset, now)) opened++; }
            return opened;
        }

        public static void Run()
        {
            T.Run("power on: nothing while the TV stays on, an ordinary start opens nothing", () =>
            {
                var w = new PowerOnWatch(false);
                T.Eq(w.Note, null, "an ordinary start says nothing");
                double now = 100;
                T.Eq(Run(w, 1, Offset, ref now, 600), 0, "ten minutes on: the dock never opens by itself");
                T.Eq(w.Armed, false, "not armed");
                // Small corrections of the wall clock (NTP, the broadcast time) are not a standby.
                T.Eq(Run(w, 1, Offset + 3, ref now, 5), 0, "a 3 s correction is not a standby");
            });

            T.Run("power on: an off state seen before the standby, then the screen on, opens once after it has settled", () =>
            {
                var w = new PowerOnWatch(false);
                double now = 100;
                Run(w, 1, Offset, ref now, 5);
                T.Eq(w.Tick(4, Offset, now += 1), false, "standby: nothing opens");
                T.True(w.Note != null && w.Note.Contains("power state 4"), "the off state is logged");
                T.Eq(w.Armed, true, "armed");
                // The freeze: the monotonic clock stands still, so the next tick comes one second later, with the screen on.
                T.Eq(w.Tick(1, Offset, now += 1), false, "the screen has just come on: it settles first");
                T.Eq(w.Tick(1, Offset, now += 1), false, "1 s on");
                T.Eq(w.Tick(1, Offset, now += 1), true, "2 s on: the dock opens");
                T.True(w.Note != null && w.Note.Contains("the dock opens"), "and says so");
                T.Eq(Run(w, 1, Offset, ref now, 120), 0, "once per power-on");
            });

            T.Run("power on: a standby the ticks did not see is caught by the wall clock jumping", () =>
            {
                var w = new PowerOnWatch(false);
                double now = 100;
                Run(w, 1, Offset, ref now, 5);
                // pm/state never read off (the TV froze within a second of the power key); after the wake the TV sets its wall clock:
                // the monotonic clock stood still for eight hours, so wall - monotonic grows by them.
                double after = Offset + 8 * 3600;
                T.Eq(w.Tick(1, Offset, now += 1), false, "the first tick after the wake, before the clock is set");
                T.Eq(w.Tick(1, after, now += 1), false, "the clock is set: armed, settling");
                T.True(w.Note != null && w.Note.Contains("28800 s"), "the jump is logged");
                T.Eq(Run(w, 1, after, ref now, 3), 1, "then the dock opens");
                T.Eq(Run(w, 1, after, ref now, 60), 0, "and only once");
            });

            T.Run("power on: a wake with the screen off opens nothing until the screen comes on", () =>
            {
                var w = new PowerOnWatch(false);
                double now = 100;
                Run(w, 1, Offset, ref now, 5);
                // A standby task: the TV wakes at night with its screen off, the clock is set, the TV sleeps again.
                double night = Offset + 5 * 3600;
                T.Eq(Run(w, 4, night, ref now, 300), 0, "five minutes awake with the screen off: nothing opens");
                double morning = night + 6 * 3600;
                T.Eq(Run(w, 1, morning, ref now, 3), 1, "the screen on in the morning: it opens");
            });

            T.Run("power on: screen off and on again (Picture Off, the launcher's own Screen off) counts as switched on", () =>
            {
                var w = new PowerOnWatch(false);
                double now = 100;
                Run(w, 1, Offset, ref now, 5);
                T.Eq(Run(w, 3, Offset, ref now, 30), 0, "screen off");
                T.Eq(Run(w, 1, Offset, ref now, 3), 1, "screen on again: it opens");
            });

            T.Run("power on: a start for a power-on opens once the screen is on", () =>
            {
                var w = new PowerOnWatch(true);
                T.True(w.Armed && w.Note != null, "armed at start, and logged");
                double now = 10;
                T.Eq(Run(w, 1, Offset, ref now, 3), 1, "a cold boot with the screen on: it opens after the settle");
                T.Eq(Run(w, 1, Offset, ref now, 60), 0, "once");

                w = new PowerOnWatch(true);
                now = 10;
                T.Eq(Run(w, 4, Offset, ref now, 60), 0, "started while the TV is in standby: nothing");
                T.Eq(Run(w, 1, Offset, ref now, 3), 1, "it opens when the TV is switched on");
            });

            T.Run("power on: a power state that cannot be read leaves the clock and the start to decide", () =>
            {
                var w = new PowerOnWatch(false);
                double now = 100;
                T.Eq(Run(w, -1, Offset, ref now, 60), 0, "unreadable, nothing else: nothing opens");
                T.Eq(Run(w, -1, Offset + 3600, ref now, 3), 1, "a standby by the clock opens it");
                w = new PowerOnWatch(false);
                now = 100;
                w.Tick(-1, Offset, now += 1);
                T.True(w.Note != null && w.Note.Contains("unreadable"), "an unreadable state is logged once");
                w.Tick(-1, Offset, now += 1);
                T.Eq(w.Note, null, "not at every tick");
            });

            T.Run("power on: the launcher's wiring", () =>
            {
                string src = LauncherSource();
                T.True(src.Contains("if (_homeLaunch == null && Flag(args, \"--open-at-power-on\")) StartPowerOnWatch(Flag(args, \"--powered-on\"));"),
                    "the watch runs only with --open-at-power-on and never in custom launcher mode; --powered-on arms it at start");
                T.True(src.Contains("Efl.vconf_get_int(PowerOnWatch.StateKey, out state) != 0) state = -1;"), "an unreadable power state is handed in as such");
                T.True(src.Contains("return 1;   // keep the timer"), "one timer for the life of the process");
                int tick = src.IndexOf("private static byte OnPowerOnTick", StringComparison.Ordinal);
                int show = tick < 0 ? -1 : src.IndexOf("ShowDock();", tick, StringComparison.Ordinal);
                T.True(show > tick && show - tick < 1500, "a power-on opens the dock as the service's show does");
                T.Eq(PowerOnWatch.StateKey, "memory/pm/state", "deviced's power state");
            });
        }
    }
}
