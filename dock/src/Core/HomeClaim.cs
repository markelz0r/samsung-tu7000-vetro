using System;
using System.Globalization;
using System.IO;

namespace Launcher.Core
{
    /// <summary>What the service's `claim` word asks of the window: nothing (no --claim-home), a first grab, or a grab held already, renewed.</summary>
    internal enum ClaimPlan { None, Grab, Renew }

    /// <summary>
    /// The state of the Home claim (--claim-home, #184): the window's exclusive grab of XF86Home at the compositor.
    ///
    /// Two ways lead to a grab. The first is the one every TV has: after the input reader has heard a real press of the home code, the dock's
    /// show claims Home once (TryOnShow). The second is the service's `claim` word on the FIFO (Request). The TU7000 needs it: there the home code
    /// is Info (188), and the remote bridge holds the remote and keeps 188 back, so the reader never hears it and a launcher that was started
    /// again (the TV ends it at power-off, the supervision starts a new one) was left without the claim, and Home opened Samsung's. The service
    /// hears the remote through the bridge, so its word stands for the real press. A request is never one-shot: a refused grab is tried again
    /// at the next request, and a held one is let go and taken again (Renew), for a wake after which the compositor may have dropped it.
    ///
    /// Ecore's key events are watched once for the life of the process, whatever the number of grants (NeedKeys / KeysWatching).
    /// Pure: no compositor, so the order of the steps is tested.
    /// </summary>
    internal sealed class HomeClaim
    {
        public HomeClaim(bool enabled) { Enabled = enabled; }

        /// <summary>--claim-home was given.</summary>
        public bool Enabled { get; }
        /// <summary>A press of the home code was read, or the service asked: the remote is heard.</summary>
        public bool Vouched { get; private set; }
        /// <summary>A grab has been tried at least once (the automatic claim at the dock's show is made only once).</summary>
        public bool Tried { get; private set; }
        /// <summary>The compositor granted the last grab tried.</summary>
        public bool Claimed { get; private set; }
        /// <summary>Ecore's key events are watched (installed once, never again).</summary>
        public bool KeysWatched { get; private set; }

        /// <summary>The input reader heard the home code.</summary>
        public void RawPress() { Vouched = true; }

        /// <summary>The automatic claim at the dock's show: once, and only after the remote has been heard.</summary>
        public bool TryOnShow() { return Enabled && Vouched && !Tried; }

        /// <summary>The service's `claim`: a grab, or the renewal of the one held.</summary>
        public ClaimPlan Request()
        {
            if (!Enabled) return ClaimPlan.None;
            Vouched = true;
            return Claimed ? ClaimPlan.Renew : ClaimPlan.Grab;
        }

        /// <summary>Records how a grab went. True when ecore's key events still have to be watched (a grant, and no watch yet).</summary>
        public bool Result(bool granted)
        {
            Tried = true;
            Claimed = granted;
            return granted && !KeysWatched;
        }

        /// <summary>The watch of ecore's key events was set up (ok) or refused; a refused one is tried again at the next grant.</summary>
        public void KeysWatching(bool ok) { if (ok) KeysWatched = true; }

        /// <summary>The word in the log line of a grab: granted, renewed or refused.</summary>
        public static string Outcome(bool granted, bool renew) { return granted ? (renew ? "renewed" : "granted") : "refused"; }
    }

    /// <summary>
    /// tvlauncher.homeclaim: the launcher's pid while the compositor grants it Home. The service sends Home by name down the FIFO only while
    /// this file names the running launcher (key-routing.js), and asks for a claim when it does not (dock.js keepHomeClaim).
    /// </summary>
    internal static class HomeClaimFile
    {
        /// <summary>
        /// A grant writes the pid, through a temporary file renamed over it so a reader never sees half of it; anything else removes the file.
        /// Never throws: returns the reason when the file could not be changed, otherwise null.
        /// </summary>
        public static string Write(string path, bool granted, int pid)
        {
            string tmp = path + ".tmp";
            try
            {
                if (granted)
                {
                    File.WriteAllText(tmp, pid.ToString(CultureInfo.InvariantCulture));
                    File.Move(tmp, path, true);
                }
                else if (File.Exists(path)) File.Delete(path);
                return null;
            }
            catch (Exception ex)
            {
                try { if (File.Exists(tmp)) File.Delete(tmp); } catch (Exception) { }
                return ex.Message;
            }
        }
    }
}
