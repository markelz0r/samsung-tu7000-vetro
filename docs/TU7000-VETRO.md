# Vetro on the UE50TU7020KXXU

This fork adapts upstream Vetro 0.7.6 to the rooted
`UE50TU7020KXXU` / `T-KTSU2DEUC-2743.0` television. It keeps the upstream MIT
code and adds an explicit Tizen 5.5 runtime profile, a persistent `tiz0wn`
root-queue adapter, and the remote-input/dock changes needed by this model.

## Target

- Model: `UE50TU7020KXXU`
- Firmware: `T-KTSU2DEUC-2743.0`
- Tizen: 5.5
- Package ID: `vetrotvapp`
- Service runtime: Node.js 4.4
- Native host: `/usr/bin/dotnet-launcher --standalone`
- Dashboard port: `8099`

Root setup is documented in [`TU7000-ROOTING.md`](TU7000-ROOTING.md).

## Runtime profile

`app/service/dock-runtime.js` is generated with the Tizen 5.5 switch enabled by
`VETRO_TIZEN55=1`. The profile changes only the runtime paths and host:

| Item | TU7000 value |
|---|---|
| Shared state | `/opt/usr/apps/vetrotvapp/shared/vetro` |
| Dock PID | `tvlauncher.pid` in the shared directory |
| Dock FIFO | `tvlauncher.fifo` in the shared directory |
| Home claim | `tvlauncher.homeclaim` in the shared directory |
| Dock log | `tvlauncher.log` in the shared directory |
| Launcher settings | `/opt/usr/home/owner/share/vetro-dock-tizen55.json` |
| Tuner settings | `/opt/usr/home/owner/share/vetro-tuner-tizen55.json` |
| AUL app/package ID | `vetrotvapp` |
| Launcher home code | `63` (Home), as on stock |
| Info token | `188`, held back by the bridge |
| Home claim at start | `--claim-at-start`, kept by the service |
| Open at power-on | `--open-at-power-on` (dashboard switch, on by default); `--powered-on` for a start made for a power-on |
| Launcher sounds | `--nav-sounds` (dashboard switch, on by default), `--open-sounds` (dashboard switch, off by default) |

The launcher DLL is run by absolute path from the installed WGT. The service
does not require `/usr/bin/dotnet`.

## Root integration

`rooting/service/tiz0wn-agent.js` adapts Vetro's platform execution to the
existing `tiz0wn` file queue:

- jobs are written as `<name>.tmp` and atomically renamed to `<name>.sh`;
- the privileged agent claims and executes one job at a time;
- results are read from the framed `.txt` and `.done` files;
- no listener, child process or new authentication channel is added.

The package embeds `VETRO_ROOT_BACKEND=tiz0wn-queue` through the generated
`service/vetro-local.js`. A stock Vetro update must not overwrite that module.

## Boot and SMACK

`app/service/plugin-launcher.js` prepares the TU7000 traversal rules before it
supervises the dock:

- `_ User::Home wx`
- `_ User::Pkg::vetrotvapp::RO rx`

The dock share is created with mode `0777` and a `*` label so the service can
save generated catalogs. The remote helper files are staged under
`/opt/share/vetro` with `User::Pkg::vetrotvapp::RO` labels.

## Remote keys

The physical-input bridge holds every remote and forwards ordinary keys through
a uinput copy. The TU7000 profile holds these codes for Vetro:

| Code | Key | Route |
|---|---|---|
| `63` | Home | Vetro dock, through the launcher's Home claim (below); Samsung's Home when the claim is refused |
| `188` | Info | Also opens/toggles Vetro (FIFO `toggle`) |
| `66` | Mute | Vetro volume pill |
| `67` | Volume − | Vetro volume pill |
| `68` | Volume + | Vetro volume pill |

Info is also mapped to the dock FIFO `toggle` route, a second way to open the
dock beside Home. Ordinary navigation, Return and Back remain native.

## Home claim

Home opens the dock through an exclusive grab of `XF86Home` at the Tizen
keyrouter, made by the launcher's window. The launcher writes its pid to
`tvlauncher.homeclaim` while the grab is granted, and the service sends Home
down the FIFO only when that file names the running launcher.

Stock Vetro grabs Home at the dock's first show after its reader has heard a
Home press. On the TU7000 the launcher is started again often: by the
dashboard's switch, a setting that restarts it, a rebuild, or the supervision
after the TV ended it at power-off. A new process starts without the claim, so
the first Home presses after it reached Samsung's Home. (Before this, the
profile's launcher home code was Info `188`, which the bridge holds back, so a
new launcher claimed Home only during a bridge restart.)

The TU7000 profile therefore:

1. starts the launcher with `--claim-at-start`: the claim is made once the
   main loop runs, mapping the window for a moment without taking the focus;
2. reads `tvlauncher.homeclaim` with every supervision check. When it does not
   name the running launcher, or after a wake (the compositor may drop the grab
   over standby), one `claim` goes down the FIFO and the launcher grabs Home,
   or renews the grab it holds;
3. sends at most three requests per launcher process, counted again after each
   wake, one at a time and only while the launcher runs. After that Samsung's
   Home keeps the key, and the dashboard's dock status says so
   (`homeClaim: {held, requests, gaveUp}`).

Nothing is restarted for the claim. Switching the launcher off stops the
process, which releases the grab, and removes the claim file. The Remapper's
Home goes through the same claim file, so it follows the same state.

## Open at power-on

The launcher opens by itself when the TV is switched on, from standby or from
cold, as if Home had been pressed: untouched, it closes after 20 s. The switch
is in the dashboard under Vetro UI → Launcher → Home and sources → **Open at
power-on**, on by default. It is a start argument (`--open-at-power-on`), so
turning it on or off restarts the launcher. The custom launcher mode never
opens the dock, so there the switch is only saved.

The launcher usually lives through a standby: the TV freezes it and thaws it
at the wake. It watches for the power-on itself, once a second
(`dock/src/Core/PowerOn.cs`), from two signals:

1. deviced's power state, `memory/pm/state` (1 on, 2 dimmed, 3 screen off,
   4 standby, 5 sleep), read in the process through `vconf_get_int`. An off
   state seen before the freeze is enough;
2. the wall clock against the monotonic one. This kernel (4.1) does not add
   the time spent asleep to `CLOCK_BOOTTIME` (its offset in
   `/proc/timer_list` stays 0) and the monotonic clock stops, but the TV sets
   its wall clock again after the wake, so `CLOCK_REALTIME - CLOCK_MONOTONIC`
   jumps by about the time the TV was off. A jump of 10 s or more counts. This
   catches a freeze that came too soon after the power key for a tick to see
   the off state.

After either one, the dock opens once the screen has been on for 1.5 s, so
the TV's own picture comes first. A wake with the screen off (a standby task
at night) opens nothing until the screen comes on. Picture Off and the
launcher's own Screen off count as off too: the dock opens when the screen
comes back. A power state that cannot be read counts as on, so the clock
decides alone.

A launcher that starts for a power-on is told so (`--powered-on`) and opens
once the screen is on. The service adds it to the supervision's start of a
launcher that is not running when the start is in the boot window of the
service run that came up with the TV (a cold boot), or within 2 minutes of a
wake the supervision saw (the TV may end the launcher at power-off). A restart
after a crash while the TV is on opens nothing (`dock.js powerOnStart`).

The launcher log shows each step: `power: power state 4 (screen off)`,
`power: the wall clock moved 188 s against the monotonic one: the TV was in
standby`, `power: the TV was switched on: the dock opens`.

Tried on the TV on 2026-12-15: a 19 s off and on was seen by the power state
(4, then 1; no freeze), and a standby of about three minutes by the clock (the
freeze came before a tick saw state 4). Both times the dock opened about 2 s
after the screen came on. The start after a cold boot (`--powered-on`) is
covered by the tests only.

The switch is saved in the Settings file when the launcher has it, and
skipped, with the reason, when such a file is loaded on a Vetro without it.
The stock profile is unchanged: it keeps upstream's `showAtPowerOn` for 2022
and later firmware, and has no switch.

## Launcher sounds

The launcher plays Samsung's own interface sounds, the ones Samsung Home plays
while the TV's Sound Feedback is on. Two switches in the dashboard under
Vetro UI → Launcher → Home and sources → Vetro launcher:

- **Navigation sounds** (`--nav-sounds`, on by default): a move for a focus
  that moved (the row, the Sources page, the Control center and its cards, a
  tile being carried, the number pad), a select for an OK that does something
  (an app, a page, a row of a card, a hold that moves or adds a tile, the
  pad's Done), a back for Back and Exit, and the keyboard's click for a digit
  typed or erased on the number pad. A key that changes nothing (Left on the
  first tile) is silent, as on this TV's Samsung Home: its "no key" sound is
  not in the firmware.
- **Open and close sounds** (`--open-sounds`, off by default): Samsung Home's
  longer sweeps (1.3 s and 1 s) when Home opens and closes the launcher.

A dock that opens or closes by itself (at power-on, when idle, for an app it
launched) is silent. Both are start arguments, so a change restarts the
launcher; the custom launcher mode draws no dock and plays nothing.

The sounds are the firmware's, in `/usr/share/feedback/sound/operation`
(48 kHz stereo WAV), under the names libfeedback's `sound.conf` gives its
patterns: `move.wav`, `select.wav`, `back.wav`, `ime_select.wav`,
`ime_backspace.wav`, `home_open.wav`, `home_close.wav`. None of them is in the
package or in this repository.

They are played the way Samsung's libfeedback plays them on this TV (read from
its code on 2026-12-15): `mm_sound_play_keysound` in `libmmfkeysound.so.0`,
which writes one 1152-byte record (the file, the role `system`, the default
gain) to PulseAudio's keytone pipe, `/tmp/keytone`. PulseAudio mixes the sound
in at the TV's level for system sounds. libfeedback plays nothing while Sound
Feedback (`db/menu/system/general/sound_feedback`) is off; the launcher makes
the call itself, so its own switches decide. A call that takes longer than
0.25 s (the library retries a full pipe for up to a second) pauses the sounds
for a minute; a firmware without the library plays nothing. The mapping is
`dock/src/Core/UiSounds.cs`, the call `dock/src/Native/KeySound.cs`.

The launcher log says which are on at start (`sounds: navigation sounds on,
open and close sounds off`) and logs a failed call (`sound: move.wav rc=…`, at
most five).

Tried on the TV on 2026-12-15: the sounds heard at Samsung's level with no
delay to the key on the row and the Sources page, opening an app, Back, and
Home opening and closing the launcher; both switches turned off and on from
the dashboard, each restarting the launcher with its argument. The Control
center and the number pad were off on that TV: their sounds are covered by
the tests only.

The switches are saved in the Settings file when the launcher has them, and
skipped, with the reason, when such a file is loaded on a Vetro without them.
The stock profile has no sounds and no switches.

## Volume response

Vol+, Vol− and Mute are held back by the input bridge and written by the
service straight to the launcher's FIFO (`volup`, `voldown`, `volmute`). Only
when that write fails does the word go through the root agent's queue, which
takes about a second per command on this TV.

Two faults sent every key the slow way (found 2026-12-15):

1. the service runs on Node 4.4.3, which has no `fs.constants`: the direct
   open threw before it opened anything. `compat.js` now gives Node 4.4 the
   `constants` module there;
2. an `ENOENT` on Tizen 5.5 was remembered for the whole service run, as if
   the package's namespace could not see the root-made FIFO. It can (opened as
   uid 5001 under `User::Pkg::vetrotvapp`); the `ENOENT` is the launcher's
   start removing and remaking the FIFO. A key pressed during any launcher
   restart left volume at a second per step until the service restarted.
   `ENOENT` is no longer remembered, and `EACCES`/`EPERM` (also possible in the
   moment between the launcher's `mkfifo` and its `chmod 0666` and Smack label)
   hold for 2 s only.

The root-agent and native Samsung fallbacks are unchanged: a key pressed while
the launcher restarts still reaches Samsung, so Mute there is Samsung's own
mute, with its banner.

## Updates

This build takes no Vetro self-update. A bundle signed with Vetro's release
key would put upstream's service, launcher and dashboard over the TU7000 ones
(the Tizen 5.5 profile, the Home claim, the volume route), so the TU7000
profile (`upstreamUpdates: false` in `dock-runtime.js`) gives the updater no
key: the dashboard shows "updates are installed with Apps2Samsung", its check
button is off, and `/update/apply` refuses every bundle (`no-key`). Install a
new build with Apps2Samsung, as described below.

## Build

Install the signing builder dependencies locally:

```sh
cd rooting/on-boot-probe
npm ci
cd ..
```

Build the native launcher:

```sh
cd dock
dotnet build -c Release -p:TargetFramework=netcoreapp3.0
cp bin/Release/netcoreapp3.0/tvlauncher-dotnet.dll ../app/native/dock/
cd ..
```

Build the TU7000 integration WGT with your own certificate profile:

```sh
export VETRO_TIZEN55=1
export AUTHOR_P12='/path/to/author.p12'
export DIST_P12='/path/to/distributor.p12'
export AUTHOR_PW='<author password>'
export DIST_PW='<distributor password>'
export OUT='/path/to/vetro-tu7020.wgt'
node rooting/build.cjs
```

Certificates and passwords are never repository content. The builder has no
password fallback.

## Install

Use an official installer that can sign for the target TV. The local WGT is
not modified by installation. After installation:

1. open Vetro once on the TV;
2. verify the root agent is connected;
3. enable the launcher;
4. verify Home/Info and ordinary navigation;
5. enable the volume bar and test Volume +/−/Mute;
6. set Developer Mode **Host PC IP** to `127.0.0.1`;
7. restart the TV and verify the service, dock and remote bridge return.

Do not expose port 8099, SDB or the root queue outside the trusted LAN.

## State and rollback

Vetro state remains under:

- `/opt/usr/home/owner/share`: the launcher's and the tuner's settings
  (`vetro-dock-tizen55.json`, `vetro-tuner-tizen55.json`), the Remapper's
  `vetro-remap.json` and Vetro's other `vetro-*` files;
- `/opt/usr/apps/vetrotvapp/shared/vetro`: what the launcher and the tuner
  read themselves (app lists, tile pictures, the tuner's features file) and
  their runtime files.

A package install (Apps2Samsung, 2026-12-15) recreates the package's `shared/`
folder, so `shared/vetro` comes back empty. The settings are kept in the
owner's share for that reason: after an install the launcher keeps its switch
and settings, and the supervision starts it and builds its app lists again.
Pictures uploaded for tiles are still in `shared/vetro`, which the launcher
can read and the owner's share it cannot, so they have to be uploaded again
after an install.

Builds before this change kept both settings files in `shared/vetro`. At its
first start this build copies such a file to the owner's share when it is
newer than the one there (`state-move.js`), and leaves the old file in place
for an earlier build. An install of this build over an earlier one empties
`shared/vetro` before this build starts, so nothing is left to copy: copy
`vetro-dock.json` to `/opt/usr/home/owner/share/vetro-dock-tizen55.json`
(owner `owner:users`) before such an install, or turn the launcher on again
after it.

Apps2Samsung reaches a TV whose Host PC IP is `127.0.0.1` through Vetro's own
SDB tunnel on port 26201, which needs **Allow SDB from the local network** on
during the install. Its pre-install check still warns that the install service
is not running (it probes port 26101); `--yes` passes it. Turn the switch off
again afterwards.

The root carrier and its rollback are independent of Vetro. Removing or
restoring Vetro does not restore the firmware carrier. Follow the root rollback
ladder in `TU7000-ROOTING.md` for carrier changes.

## Tests

Run from the repository root on Linux or WSL:

```sh
node app/tests/run.cjs
node rooting/tests/run.cjs
dotnet run -c Release --project dock/tests
dotnet run -c Release --project tuner/tests
python3 .github/scripts/test_parse_log.py
python3 .github/scripts/audit_release.py
```

The complete `tiz0wn` root checks run from
`third_party/tiz0wn/exploits/tiz0wn-root` with `make verify`.

Some native tests require `/bin/sh` and Linux process semantics; run those in
WSL or Linux rather than treating a Windows-only failure as a product result.
