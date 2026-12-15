using System;

namespace Launcher.Core
{
    /// <summary>A sound the launcher plays.</summary>
    internal enum SoundCue { None, Move, Select, Back, Type, Erase, Open, Close }

    /// <summary>
    /// --nav-sounds and --open-sounds (the TU7000 fork): Samsung's own interface sounds as the dock is used, the ones Samsung Home plays
    /// while the TV's Sound Feedback is on.
    ///
    /// The sounds are the firmware's, in <see cref="Folder"/> (48 kHz stereo WAV), under the names libfeedback's sound.conf gives its
    /// patterns: MOVE_NAVIGATION and MOVE_PANEL move.wav, SELECT select.wav, MOVE_BACK and CANCEL back.wav, IME_SELECT and IME_BACKSPACE
    /// ime_select.wav and ime_backspace.wav, HOME_OPEN and HOME_CLOSE home_open.wav and home_close.wav. None of them is in the package:
    /// a firmware without one of the files plays nothing for it.
    ///
    /// They are played the way libfeedback plays them (its code on the TU7000, read on 2026-12-15): mm_sound_play_keysound
    /// (libmmfkeysound) with <see cref="VolumeConfig"/>, which writes one record (the file, the role "system", the default gain) to
    /// PulseAudio's keytone pipe, /tmp/keytone; PulseAudio mixes the file in at the TV's level for system sounds. libfeedback plays
    /// nothing while Sound Feedback (db/menu/system/general/sound_feedback) is off; the launcher calls the keysound itself, so its own
    /// switches decide.
    ///
    /// Navigation sounds (<see cref="Navigation"/>): Move for a focus that moved (the row, the Sources page, the Control center and its
    /// cards, a tile being carried, the number pad), Select for an OK that does something (an app, a page, a row of a card, the pad's
    /// Send), Back for Back and Exit, and the keyboard's two clicks for a digit typed or erased on the number pad. A key that changes
    /// nothing (Left on the first tile) is silent, as on this TV's Samsung Home: its "no key" sound (nokey.wav) is not in the firmware.
    /// Open and close sounds (<see cref="OpenClose"/>): Samsung Home's longer sweeps when Home opens or closes the dock. A dock that
    /// opens or closes by itself (at power-on, when left idle, for an app it launched) is silent.
    /// Pure: what plays, and when, is tested without a TV.
    /// </summary>
    internal sealed class UiSounds
    {
        public const string Folder = "/usr/share/feedback/sound/operation/";

        /// <summary>
        /// mm_sound_play_keysound's volume_config: VOLUME_TYPE_SYSTEM (0) | VOLUME_GAIN_DEFAULT (0), the role "system" and the default
        /// gain. Samsung's libfeedback on this TV passes -22 (its TV profile has no volume type for a pattern), which the keysound library
        /// turns into the same two: an unknown type becomes "system", an unknown gain the default.
        /// </summary>
        public const int VolumeConfig = 0;

        /// <summary>The same sound again within this long is one press delivered twice (the window and the input reader), not a second press.</summary>
        public const double RepeatGapSeconds = 0.03;

        /// <summary>
        /// A call that took longer than this blocked: the keysound library retries a full pipe for up to a second (50 times 20 ms) when
        /// PulseAudio does not read it. The sounds then pause for <see cref="PauseSeconds"/>, so the dock does not stall on every key.
        /// </summary>
        public const double StallSeconds = 0.25;
        public const double PauseSeconds = 60.0;

        public readonly bool Navigation, OpenClose;
        private SoundCue _last = SoundCue.None;
        private double _lastAt = double.NegativeInfinity;
        private double _pausedUntil = double.NegativeInfinity;

        public UiSounds(bool navigation, bool openClose) { Navigation = navigation; OpenClose = openClose; }

        public bool Any { get { return Navigation || OpenClose; } }

        /// <summary>For the launcher's log at start.</summary>
        public string Describe()
        {
            return "navigation sounds " + (Navigation ? "on" : "off") + ", open and close sounds " + (OpenClose ? "on" : "off");
        }

        /// <summary>The firmware's file for <paramref name="cue"/>, or null for <see cref="SoundCue.None"/>.</summary>
        public static string FileOf(SoundCue cue)
        {
            switch (cue)
            {
                case SoundCue.Move: return "move.wav";
                case SoundCue.Select: return "select.wav";
                case SoundCue.Back: return "back.wav";
                case SoundCue.Type: return "ime_select.wav";
                case SoundCue.Erase: return "ime_backspace.wav";
                case SoundCue.Open: return "home_open.wav";
                case SoundCue.Close: return "home_close.wav";
                default: return null;
            }
        }

        public static bool IsOpenClose(SoundCue cue) { return cue == SoundCue.Open || cue == SoundCue.Close; }

        /// <summary>
        /// The file to play for <paramref name="cue"/> at <paramref name="now"/> (seconds, monotonic), or null: its switch is off, it is
        /// the same sound again too soon, or the sounds are paused after a call that stalled.
        /// </summary>
        public string Next(SoundCue cue, double now)
        {
            string file = FileOf(cue);
            if (file == null || !(IsOpenClose(cue) ? OpenClose : Navigation)) return null;
            if (now < _pausedUntil) return null;
            if (cue == _last && now - _lastAt < RepeatGapSeconds) return null;
            _last = cue;
            _lastAt = now;
            return Folder + file;
        }

        /// <summary>
        /// A call made at <paramref name="started"/> returned at <paramref name="ended"/>. True when it stalled: the sounds pause from
        /// then on for <see cref="PauseSeconds"/>.
        /// </summary>
        public bool Played(double started, double ended)
        {
            if (ended - started <= StallSeconds) return false;
            _pausedUntil = ended + PauseSeconds;
            return true;
        }

        /// <summary>The sound of a key on the row, the Sources page or All apps (<see cref="Controller.Key"/>).</summary>
        public static SoundCue ForPage(KeyAction action, string key)
        {
            switch (action)
            {
                case KeyAction.Moved:
                case KeyAction.OpenPanel:
                case KeyAction.OpenTasks:
                    return SoundCue.Move;
                case KeyAction.Launch:
                    return SoundCue.Select;
                case KeyAction.Back:
                    return SoundCue.Back;
                case KeyAction.Hide:
                    return key == "XF86Home" ? SoundCue.Close : SoundCue.Back;
                default:
                    return SoundCue.None;
            }
        }

        /// <summary>The sound of a key on the Control center (<see cref="TaskController.Key"/>); <paramref name="cardChanged"/>: Left or Right reached another card.</summary>
        public static SoundCue ForCard(TaskAction action, string key, bool cardChanged)
        {
            switch (action)
            {
                case TaskAction.Moved:
                    return SoundCue.Move;
                case TaskAction.Left:
                case TaskAction.Right:
                    return cardChanged ? SoundCue.Move : SoundCue.None;
                case TaskAction.Open:
                    return SoundCue.Select;
                case TaskAction.Back:
                    return SoundCue.Back;
                case TaskAction.Hide:
                    return key == "XF86Home" ? SoundCue.Close : SoundCue.Back;
                default:
                    return SoundCue.None;
            }
        }

        /// <summary>
        /// The sound of a key on the number pad. OK on Done with nothing typed closes it as a choice made (Select), Back and Exit as Back.
        /// Home is the dock's: it closes the pad and opens or closes the dock, with that sound.
        /// </summary>
        public static SoundCue ForPad(PadResult result, string key)
        {
            switch (result)
            {
                case PadResult.Moved:
                case PadResult.Page:
                    return SoundCue.Move;
                case PadResult.Typed:
                    return SoundCue.Type;
                case PadResult.Erased:
                    return SoundCue.Erase;
                case PadResult.Send:
                case PadResult.SendKey:
                    return SoundCue.Select;
                case PadResult.Close:
                    if (key == "XF86Home") return SoundCue.None;
                    return key == "Return" || key == "KP_Enter" || key == "Select" ? SoundCue.Select : SoundCue.Back;
                default:
                    return SoundCue.None;
            }
        }
    }
}
