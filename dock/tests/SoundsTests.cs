using System;
using System.IO;
using Launcher.Core;

namespace Launcher.Tests
{
    // --nav-sounds and --open-sounds (the TU7000 fork): which of Samsung's sounds a key plays, when, and how the launcher wires them.
    internal static class SoundsTests
    {
        private static string Source(string relative)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "src", "Program.cs"))) dir = dir.Parent;
            T.True(dir != null, "the launcher's source is next to the tests");
            return dir == null ? "" : File.ReadAllText(Path.Combine(dir.FullName, "src", relative)).Replace("\r\n", "\n");
        }

        private static string Method(string source, string signature)
        {
            int at = source.IndexOf(signature, StringComparison.Ordinal);
            if (at < 0) return "";
            int next = source.IndexOf("\n        private static ", at + signature.Length, StringComparison.Ordinal);
            return next < 0 ? source.Substring(at) : source.Substring(at, next - at);
        }

        public static void Run()
        {
            T.Run("sounds: the firmware's files, played as Samsung's libfeedback plays them", () =>
            {
                T.Eq(UiSounds.Folder, "/usr/share/feedback/sound/operation/", "the firmware's folder");
                T.Eq(UiSounds.FileOf(SoundCue.Move), "move.wav", "Move");
                T.Eq(UiSounds.FileOf(SoundCue.Select), "select.wav", "Select");
                T.Eq(UiSounds.FileOf(SoundCue.Back), "back.wav", "Back");
                T.Eq(UiSounds.FileOf(SoundCue.Type), "ime_select.wav", "a digit typed");
                T.Eq(UiSounds.FileOf(SoundCue.Erase), "ime_backspace.wav", "a digit erased");
                T.Eq(UiSounds.FileOf(SoundCue.Open), "home_open.wav", "Home opens");
                T.Eq(UiSounds.FileOf(SoundCue.Close), "home_close.wav", "Home closes");
                T.Eq(UiSounds.FileOf(SoundCue.None), null, "nothing");
                T.Eq(UiSounds.VolumeConfig, 0, "VOLUME_TYPE_SYSTEM | VOLUME_GAIN_DEFAULT: the role and gain libfeedback ends up with");
            });

            T.Run("sounds: each switch plays its own sounds", () =>
            {
                var off = new UiSounds(false, false);
                T.Eq(off.Any, false, "both off");
                T.Eq(off.Next(SoundCue.Move, 1), null, "no navigation sound");
                T.Eq(off.Next(SoundCue.Open, 2), null, "no open sound");

                var nav = new UiSounds(true, false);
                T.Eq(nav.Next(SoundCue.Move, 1), "/usr/share/feedback/sound/operation/move.wav", "Move plays");
                T.Eq(nav.Next(SoundCue.Select, 2), "/usr/share/feedback/sound/operation/select.wav", "Select plays");
                T.Eq(nav.Next(SoundCue.Back, 3), "/usr/share/feedback/sound/operation/back.wav", "Back plays");
                T.Eq(nav.Next(SoundCue.Open, 4), null, "Home's open sweep is the other switch's");
                T.Eq(nav.Next(SoundCue.Close, 5), null, "and so is its close");
                T.Eq(nav.Next(SoundCue.None, 6), null, "nothing for nothing");

                var open = new UiSounds(false, true);
                T.Eq(open.Next(SoundCue.Move, 1), null, "no navigation sound");
                T.Eq(open.Next(SoundCue.Open, 2), "/usr/share/feedback/sound/operation/home_open.wav", "Home opens with Samsung Home's sweep");
                T.Eq(open.Next(SoundCue.Close, 3), "/usr/share/feedback/sound/operation/home_close.wav", "and closes with its own");
                T.True(open.Describe().Contains("navigation sounds off") && open.Describe().Contains("open and close sounds on"), "the start log says which");
            });

            T.Run("sounds: one press heard twice plays once, held keys keep playing", () =>
            {
                var s = new UiSounds(true, true);
                T.True(s.Next(SoundCue.Move, 10.000) != null, "a move");
                T.Eq(s.Next(SoundCue.Move, 10.010), null, "the same move from the other reader 10 ms later");
                T.True(s.Next(SoundCue.Select, 10.020) != null, "another sound right after plays");
                T.True(s.Next(SoundCue.Select, 10.060) != null, "the same sound 40 ms later is another press");
                double t = 20;
                int heard = 0;
                for (int i = 0; i < 10; i++, t += 0.1) if (s.Next(SoundCue.Move, t) != null) heard++;
                T.Eq(heard, 10, "a held Right repeating every 100 ms moves with a sound each time");
            });

            T.Run("sounds: a call that blocks pauses the sounds for a minute", () =>
            {
                var s = new UiSounds(true, false);
                T.True(s.Next(SoundCue.Move, 100) != null, "plays");
                T.Eq(s.Played(100, 100.002), false, "a 2 ms call is fine");
                T.True(s.Next(SoundCue.Select, 101) != null, "still playing");
                T.Eq(s.Played(101, 102), true, "a second-long call (PulseAudio not reading its pipe) stalled");
                T.Eq(s.Next(SoundCue.Move, 110), null, "paused");
                T.Eq(s.Next(SoundCue.Move, 161.9), null, "still paused just under a minute later");
                T.True(s.Next(SoundCue.Move, 162.1) != null, "back after the pause");
            });

            T.Run("sounds: the row, the Sources page and All apps", () =>
            {
                T.Eq(UiSounds.ForPage(KeyAction.Moved, "Right"), SoundCue.Move, "the focus moved");
                T.Eq(UiSounds.ForPage(KeyAction.OpenPanel, "Up"), SoundCue.Move, "up to the Sources page");
                T.Eq(UiSounds.ForPage(KeyAction.OpenTasks, "Down"), SoundCue.Move, "down to the Control center");
                T.Eq(UiSounds.ForPage(KeyAction.Launch, "Return"), SoundCue.Select, "OK opens");
                T.Eq(UiSounds.ForPage(KeyAction.Back, "XF86Back"), SoundCue.Back, "Back from the Sources page");
                T.Eq(UiSounds.ForPage(KeyAction.Hide, "XF86Back"), SoundCue.Back, "Back closes the dock");
                T.Eq(UiSounds.ForPage(KeyAction.Hide, "XF86Exit"), SoundCue.Back, "Exit too");
                T.Eq(UiSounds.ForPage(KeyAction.Hide, "XF86Home"), SoundCue.Close, "Home closes it with Home's sound");
                T.Eq(UiSounds.ForPage(KeyAction.None, "Left"), SoundCue.None, "Left on the first tile changes nothing: silent");

                // What Controller.Key says on the row: a move that did not happen is silent.
                var ctl = new Controller(new DockLayout(3, 1920, 1080));
                ctl.Show();
                int index;
                T.Eq(UiSounds.ForPage(ctl.Key("Left", out index), "Left"), SoundCue.None, "Left on the first tile");
                T.Eq(UiSounds.ForPage(ctl.Key("Right", out index), "Right"), SoundCue.Move, "Right to the second");
            });

            T.Run("sounds: the Control center and the number pad", () =>
            {
                T.Eq(UiSounds.ForCard(TaskAction.Moved, "Down", false), SoundCue.Move, "a row of a card");
                T.Eq(UiSounds.ForCard(TaskAction.Right, "Right", true), SoundCue.Move, "the next card");
                T.Eq(UiSounds.ForCard(TaskAction.Right, "Right", false), SoundCue.None, "no card past the last: silent");
                T.Eq(UiSounds.ForCard(TaskAction.Open, "Return", false), SoundCue.Select, "OK on a row");
                T.Eq(UiSounds.ForCard(TaskAction.Back, "XF86Back", false), SoundCue.Back, "Back to the row");
                T.Eq(UiSounds.ForCard(TaskAction.Hide, "XF86Exit", false), SoundCue.Back, "Exit closes the dock");
                T.Eq(UiSounds.ForCard(TaskAction.Hide, "XF86Home", false), SoundCue.Close, "Home closes it");
                T.Eq(UiSounds.ForCard(TaskAction.None, "Up", false), SoundCue.None, "nothing happened");

                T.Eq(UiSounds.ForPad(PadResult.Moved, "Right"), SoundCue.Move, "the pad's focus moved");
                T.Eq(UiSounds.ForPad(PadResult.Page, "Down"), SoundCue.Move, "to the other page");
                T.Eq(UiSounds.ForPad(PadResult.Typed, "Return"), SoundCue.Type, "a digit typed: the keyboard's click");
                T.Eq(UiSounds.ForPad(PadResult.Erased, "BackSpace"), SoundCue.Erase, "a digit erased");
                T.Eq(UiSounds.ForPad(PadResult.Send, "Return"), SoundCue.Select, "Done sends the number");
                T.Eq(UiSounds.ForPad(PadResult.SendKey, "Return"), SoundCue.Select, "a colour key sends");
                T.Eq(UiSounds.ForPad(PadResult.Close, "Return"), SoundCue.Select, "Done with nothing typed closes as a choice");
                T.Eq(UiSounds.ForPad(PadResult.Close, "XF86Back"), SoundCue.Back, "Back closes it");
                T.Eq(UiSounds.ForPad(PadResult.Close, "XF86Home"), SoundCue.None, "Home's sound is the dock's");
                T.Eq(UiSounds.ForPad(PadResult.None, "Up"), SoundCue.None, "nothing happened");
            });

            T.Run("sounds: how the launcher wires them", () =>
            {
                string program = Source("Program.cs");
                T.True(program.Contains("new UiSounds(Flag(args, \"--nav-sounds\"), Flag(args, \"--open-sounds\"))"), "two start arguments, one per switch");
                T.True(program.Contains("private static UiSounds _sounds = new UiSounds(false, false);"), "off unless the service asks for them");
                T.True(program.Contains("KeySound.Play(path, UiSounds.VolumeConfig)"), "played through Samsung's keysound call");
                T.True(program.Contains("Cue(UiSounds.ForPage(action, key))"), "the row's keys");
                T.True(program.Contains("Cue(UiSounds.ForCard(action, key, next != _cardFocus))"), "the Control center's keys");
                T.True(program.Contains("Pressed = delegate (PadResult r, string k) { Cue(UiSounds.ForPad(r, k)); }"), "the number pad's keys");
                string home = Method(program, "private static void HomePress(bool raw)");
                T.True(home.Contains("Cue(SoundCue.Close); HideDock();") && home.Contains("Cue(SoundCue.Open); ShowDock();"), "Home opens and closes with Home's sounds");
                T.True(!Method(program, "private static byte OnPowerOnTick(IntPtr data)").Contains("Cue("), "the dock opening by itself at power-on is silent");
                T.True(!Method(program, "private static byte OnIdle(IntPtr data)").Contains("Cue("), "and so is it closing when idle");
                string native = Source(Path.Combine("Native", "KeySound.cs"));
                T.True(native.Contains("\"libmmfkeysound.so.0\"") && native.Contains("EntryPoint = \"mm_sound_play_keysound\""), "the firmware's keysound library");
                T.True(native.Contains("catch (DllNotFoundException)"), "a firmware without it plays nothing and keeps going");
                T.True(Source(Path.Combine("Ui", "NumberPad.cs")).Contains("if (Pressed != null) Pressed(r, key);"), "the pad tells what each key did");
            });
        }
    }
}
