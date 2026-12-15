using System;
using System.Runtime.InteropServices;

namespace Launcher.Native
{
    /// <summary>
    /// Samsung's call for an interface sound (libmmfkeysound), the one its libfeedback makes; what is played and when is
    /// <see cref="Launcher.Core.UiSounds"/>. Read from the TU7000's firmware on 2026-12-15: mm_sound_play_keysound(filename,
    /// volume_config) checks that PulseAudio is up (/tmp/.pulseaudio_ready) and that the file is there, then writes one 1152-byte record
    /// (the path, the role, the gain type) to /tmp/keytone, opened with O_WRONLY | O_NONBLOCK; 0 when the record went. A full pipe is
    /// tried again up to 50 times, 20 ms apart. The same record written from a root shell on the TU7000 the same day was heard at
    /// Samsung's level.
    /// </summary>
    internal static class KeySound
    {
        private const string Lib = "libmmfkeysound.so.0";
        [DllImport(Lib, EntryPoint = "mm_sound_play_keysound")] private static extern int PlayKeysound(string filename, int volumeConfig);

        private static bool _missing;

        /// <summary>Plays a WAV file: 0 when it went to PulseAudio, the library's error otherwise, -1 when the library or its call is not on this firmware.</summary>
        public static int Play(string path, int volumeConfig)
        {
            if (_missing) return -1;
            try { return PlayKeysound(path, volumeConfig); }
            catch (DllNotFoundException) { _missing = true; return -1; }
            catch (EntryPointNotFoundException) { _missing = true; return -1; }
        }
    }
}
