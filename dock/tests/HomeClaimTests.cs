using System;
using System.IO;
using System.Text;
using Launcher.Core;

namespace Launcher.Tests
{
    // The Home claim (--claim-home, --claim-at-start, the FIFO's `claim`): HomeClaim's steps, the claim file, and how the launcher wires them.
    internal static class HomeClaimTests
    {
        private static string LauncherSource()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "src", "Program.cs"))) dir = dir.Parent;
            T.True(dir != null, "the launcher's source is next to the tests");
            return dir == null ? "" : File.ReadAllText(Path.Combine(dir.FullName, "src", "Program.cs")).Replace("\r\n", "\n");
        }

        private static string Body(string source, string head)
        {
            int a = source.IndexOf(head, StringComparison.Ordinal);
            int b = a < 0 ? -1 : source.IndexOf("\n        private static ", a + head.Length, StringComparison.Ordinal);
            return a < 0 || b < 0 ? "" : source.Substring(a, b - a);
        }

        private static int Count(string text, string what)
        {
            int n = 0;
            for (int i = text.IndexOf(what, StringComparison.Ordinal); i >= 0; i = text.IndexOf(what, i + what.Length, StringComparison.Ordinal)) n++;
            return n;
        }

        public static void Run()
        {
            T.Run("home claim: the FIFO word", () =>
            {
                var bytes = Encoding.ASCII.GetBytes("claim\nCLAIM \nclaims\n");
                var r = new CommandBuffer().Feed(bytes, bytes.Length);
                T.Eq(r.Count, 2, "claim, in any case and with spaces; a longer word is not it");
                T.Eq(r[0], Command.Claim, "claim command (the service asks the window to claim Home now)");
            });

            T.Run("home claim: without --claim-home nothing is claimed, whatever is asked", () =>
            {
                var c = new HomeClaim(false);
                c.RawPress();
                T.True(!c.TryOnShow(), "no claim at the dock's show");
                T.Eq(c.Request(), ClaimPlan.None, "the service's word does nothing");
                T.True(!c.Tried && !c.Claimed, "nothing tried");
            });

            T.Run("home claim: at the dock's show, once, after a real press (upstream)", () =>
            {
                var c = new HomeClaim(true);
                T.True(!c.TryOnShow(), "no press heard yet: Samsung's Home keeps the key");
                c.RawPress();
                T.True(c.TryOnShow(), "a press heard: claimed at its show");
                T.True(c.Result(true), "the first grant asks for ecore's key watch");
                c.KeysWatching(true);
                T.True(c.Claimed && c.Tried, "held");
                T.True(!c.TryOnShow(), "the next shows do not claim again");
                var refused = new HomeClaim(true);
                refused.RawPress();
                T.True(!refused.Result(false), "a refusal watches no keys");
                T.True(!refused.TryOnShow(), "a refused claim at a show is not tried at every show");
            });

            T.Run("home claim: the service's request needs no press, and is never one-shot", () =>
            {
                var c = new HomeClaim(true);
                T.Eq(c.Request(), ClaimPlan.Grab, "no press heard (the bridge keeps the home code from the reader): grabbed anyway");
                T.True(c.Vouched, "the request stands for the press");
                T.True(!c.Result(false), "refused: no key watch");
                T.True(!c.Claimed, "not held");
                T.Eq(c.Request(), ClaimPlan.Grab, "a refused grab is tried again at the next request");
                T.True(c.Result(true), "granted: the key watch is set up now");
                c.KeysWatching(true);
                T.Eq(c.Request(), ClaimPlan.Renew, "held: the next request (a wake) renews it");
                T.True(!c.Result(true), "renewed: the key watch is not added a second time");
                T.True(!c.Result(false), "a renewal refused");
                T.True(!c.Claimed, "is not held");
                T.Eq(c.Request(), ClaimPlan.Grab, "and is grabbed again, not renewed");
                T.True(!c.Result(true), "granted again: still one key watch for the life of the process");
                T.True(!c.TryOnShow(), "after a request the show does not claim on top of it");
            });

            T.Run("home claim: a key watch that was refused is tried again at the next grant", () =>
            {
                var c = new HomeClaim(true);
                c.Request();
                T.True(c.Result(true), "first grant");
                c.KeysWatching(false);
                T.True(!c.KeysWatched, "the watch was refused");
                c.Request();
                T.True(c.Result(true), "the next grant asks for it again");
                c.KeysWatching(true);
                c.Request();
                T.True(!c.Result(true), "once it is on, never again");
                T.Eq(HomeClaim.Outcome(true, false), "granted", "log word");
                T.Eq(HomeClaim.Outcome(true, true), "renewed", "log word");
                T.Eq(HomeClaim.Outcome(false, true), "refused", "log word");
            });

            T.Run("home claim: the claim file holds the pid on a grant and is gone otherwise", () =>
            {
                string dir = Path.Combine(Path.GetTempPath(), "tvlauncher-claim-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(dir);
                try
                {
                    string path = Path.Combine(dir, "tvlauncher.homeclaim");
                    T.Eq(HomeClaimFile.Write(path, false, 41), null, "a refusal with no file is fine");
                    T.True(!File.Exists(path), "no file");
                    T.Eq(HomeClaimFile.Write(path, true, 4242), null, "a grant");
                    T.Eq(File.ReadAllText(path), "4242", "the pid, alone (the service reads it with read -r)");
                    T.True(!File.Exists(path + ".tmp"), "no temporary file left");
                    T.Eq(HomeClaimFile.Write(path, true, 77), null, "a renewal by another process rewrites it");
                    T.Eq(File.ReadAllText(path), "77", "the new pid");
                    T.Eq(HomeClaimFile.Write(path, false, 77), null, "a refusal");
                    T.True(!File.Exists(path), "removes it");
                    string missing = Path.Combine(dir, "no-such-dir", "tvlauncher.homeclaim");
                    T.True(HomeClaimFile.Write(missing, true, 1) != null, "a file that cannot be written is reported, not thrown");
                }
                finally { Directory.Delete(dir, true); }
            });

            T.Run("home claim: the launcher's wiring (Program.cs)", () =>
            {
                string src = LauncherSource();
                T.True(src.Contains("case Command.Claim: RequestClaim(); break;"), "the FIFO's claim is answered");
                string request = Body(src, "private static void RequestClaim()");
                T.True(request.Contains("ClaimPlan plan = _claim.Request();"), "the request goes through HomeClaim");
                T.True(request.Contains("if (!_dockMapped && _premapTimer == IntPtr.Zero && _claimMapTimer == IntPtr.Zero) BeginClaimMap();"),
                    "the window is mapped for the grab only when nothing of it is mapped already");
                T.True(request.Contains("ApplyClaim(plan == ClaimPlan.Renew);"), "a held grab is renewed");
                string apply = Body(src, "private static void ApplyClaim(bool renew)");
                int unset = apply.IndexOf("if (renew) Efl.elm_win_keygrab_unset(_win, \"XF86Home\", 0, 0);", StringComparison.Ordinal);
                int set = apply.IndexOf("granted = Efl.elm_win_keygrab_set(_win, \"XF86Home\", 0, 0, 0, KeygrabExclusive);", StringComparison.Ordinal);
                T.True(unset >= 0 && set > unset, "a renewal lets the old grab go before the new one");
                T.True(apply.Contains("if (_claim.Result(granted)) WatchEcoreKeys();"), "the key watch only when HomeClaim asks for it");
                T.True(apply.Contains("HomeClaimFile.Write(_claimPath, granted, Libc.getpid());"), "the claim file follows every grab");
                T.Eq(Count(src, "WatchEcoreKeys();"), 1, "one call of the key watch, in ApplyClaim");
                T.Eq(Count(src, "Efl.ecore_event_handler_add(_ecoreKeyDown"), 1, "ecore's key handler is added in one place");
                T.True(Body(src, "private static void WatchEcoreKeys()").Contains("_claim.KeysWatching(ok);"), "the watch reports back");
                T.True(Body(src, "private static void ClaimHome()").Contains("if (!_claim.TryOnShow()) return;"), "the show's claim is the upstream one-shot");
                string show = Body(src, "private static void ShowDock()");
                int end = show.IndexOf("EndClaimMap();", StringComparison.Ordinal), map = show.IndexOf("Efl.evas_object_show(_win);", StringComparison.Ordinal);
                T.True(end >= 0 && map > end, "a dock that comes up during a claim's map takes the focus back first");
                string mapEnd = Body(src, "private static byte OnClaimMapEnd(IntPtr data)");
                T.True(mapEnd.Contains("Efl.elm_win_prop_focus_skip_set(_win, false);") && mapEnd.Contains("if (!_dockMapped) Efl.evas_object_hide(_win);"),
                    "the claim's map ends: the focus is taken again and the window put away unless the dock is up");
                T.True(src.Contains("if (_claim.Enabled && Flag(args, \"--claim-at-start\")) Efl.ecore_timer_add(ClaimAtStartSeconds, ClaimAtStartCb, IntPtr.Zero);"),
                    "--claim-at-start asks once the loop runs");
                T.True(Body(src, "private static byte OnClaimAtStart(IntPtr data)").Contains("if (!_claim.Tried)"), "not on top of a Home answered at start");
                T.True(src.Contains("Libc.unlink(_claimPath);   // one left by a launcher that was killed"), "a new process starts without a claim file");
                T.True(!src.Contains("_rawHomeSeen") && !src.Contains("_claimTried") && !src.Contains("_homeClaimed"), "the old one-shot flags are gone");
            });
        }
    }
}
