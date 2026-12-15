<p align="center">
  <img src="app/icon.png" alt="Vetro app icon" width="112">
</p>
<h1 align="center">Vetro for the Samsung TU7000</h1>
<p align="center">A working fork of <a href="https://github.com/andrearicci93/vetro">Vetro</a> 0.7.6 that brings its launcher, remapper, volume bar and debloater to one 2020 TV that upstream Vetro cannot root.</p>

> [!WARNING]
> **One TV, one firmware.** Everything here targets the `UE50TU7020KXXU` on
> firmware `T-KTSU2DEUC-2743.0` (Tizen 5.5, 2020). The root route modifies a
> read-only system partition and its values are exact for this build only
> ([`docs/TU7000-OFFSETS.md`](docs/TU7000-OFFSETS.md)). Do not use it on another
> model or firmware, and only on a TV you own or are authorized to administer; see
> [`SECURITY.md`](SECURITY.md#tu7000-root-research).

## Why this fork exists

Upstream Vetro runs on Tizen 6 to 10. On Tizen 5.5 its dashboard and app list
work, but root, and with it the launcher, the Remapper, the volume bar and the
privacy switches, is listed as *not available*: its root routes (TV-local SDB
and Samsung's debug menu) do not exist on this generation, and the TV's own
software is older (Node.js 4.4 for the service, no `/usr/bin/dotnet`, a
stricter app sandbox).

This fork closes that gap for one TV:

- a **root route for this firmware** from the [tiz0wn](https://github.com/sebastianspicker/tiz0wn)
  research project, kept as a persistent root command queue that Vetro talks to;
- a **Tizen 5.5 build profile** of Vetro, chosen at build time, that leaves the
  stock build as it is;
- **fixes found on the TV itself**, where Tizen 5.5 behaves differently from the
  TVs Vetro is developed on.

## What works on this TV

Verified on the target TV:

- the root queue, and its return after a cold boot;
- the Vetro package install, the root agent connection and the dashboard;
- the Vetro launcher opening by itself when the TV is switched on from
  standby (switch in the dashboard, on by default);
- Samsung's own interface sounds in the Vetro launcher as you move, open an
  app and go back, and optionally when Home opens and closes it (two switches
  in the dashboard);
- the Vetro launcher on the **Home** key, also after the TV wakes from standby,
  with **Info** as a second way to open it;
- ordinary remote keys passed on to the TV, and the Remapper;
- Vetro's **volume bar**, with each Vol step reaching the launcher at once;
- the Debloater: advertising and tracking, viewing-data collection, voice
  assistants, Gaming Hub, SmartThings and single components switched off, all
  reversible;
- **Block firmware and software updates**, with every update unit masked.

## What changed from upstream, and why

The base is upstream commit [`7879bd2`](https://github.com/andrearicci93/vetro/commit/7879bd2)
(the 0.7.6 release). Everything below is a source change on top of it; upstream
names, licences and notices stay in place.

### Root

| Change | Where | Why |
| --- | --- | --- |
| `tiz0wn-queue` root backend | `rooting/service/tiz0wn-agent.js`, `rooting/service/platform.js` | Vetro's commands go through the root queue the tiz0wn route leaves on the TV, one job at a time. No new listener or authentication channel is opened. |
| tiz0wn source snapshot | `third_party/tiz0wn` | The root chain for this firmware, with its hash, window, backup and rollback gates. Its private archive signing key is not included. |
| TU7000 integration payloads | `rooting/payload/` (remote input agent, `dotnet-launcher` shim, Smack traversal rules) | The remote input bridge and the native launcher have to run under Tizen 5.5's `dotnet-launcher --standalone` host and its Smack rules. |
| `VETRO_TIZEN55=1` integration build | `rooting/build.cjs` | Embeds `VETRO_ROOT_BACKEND=tiz0wn-queue` and the TU7000 payloads into the package. |

Rooting steps, safety gates and the rollback ladder: [`docs/TU7000-ROOTING.md`](docs/TU7000-ROOTING.md).

### Vetro on Tizen 5.5

| Change | Where | Why |
| --- | --- | --- |
| Tizen 5.5 runtime profile | `app/service/dock-runtime.js` (switched on by `VETRO_TIZEN55=1` in `app/build.cjs`) | The launcher runs from the package's shared folder through `dotnet-launcher --standalone`, by absolute path and AUL id, because the stock paths and `/usr/bin/dotnet` are not there. The stock profile is unchanged, and a test checks the stock launcher command. |
| TV state helper for Tizen 5.5 | `app/native/t55/` | A build of `TvState` with the .NET runtime assemblies this TV lacks (MIT, notices in `app/native/t55/licenses/`). |
| Info opens the launcher too | `app/service/volume-keys.js`, `app/service/main.js` | The input bridge holds Info (188) back and sends it to the launcher as `toggle`, a second key beside Home. |
| Home claimed at launcher start and kept | `dock/src/Core/HomeClaim.cs`, `dock/src/Program.cs` (`--claim-at-start`, FIFO word `claim`), `app/service/dock.js` (`keepHomeClaim`) | The TV ends the launcher at power-off and the supervision starts a new one. A new launcher only claimed Home after a press it never heard, so after standby Home opened Samsung's Home. Now the claim is made at start and the service renews it after a wake, at most three tries. |
| Open at power-on | `dock/src/Core/PowerOn.cs`, `dock/src/Program.cs` (`--open-at-power-on`, `--powered-on`), `app/service/dock.js` (`powerOnStart`, `setOpenAtPowerOn`), `app/service/dashboard.js` | The launcher opens by itself when the TV is switched on. It survives a standby, so it watches deviced's power state and a jump of the wall clock against the monotonic one (this kernel does not count the time asleep); a start the service makes after a boot or a wake opens it too. A dashboard switch turns it off. |
| Launcher sounds | `dock/src/Core/UiSounds.cs`, `dock/src/Native/KeySound.cs`, `dock/src/Program.cs` (`--nav-sounds`, `--open-sounds`), `app/service/dock.js` (`setSounds`), `app/service/dashboard.js` | The launcher plays the firmware's own interface sounds (`/usr/share/feedback/sound/operation`) through Samsung's keysound call, as Samsung Home does with Sound Feedback on: moving, choosing and going back (on by default), and Home opening and closing it (off by default). Nothing of the sounds is in the package. |
| Settings outside the package's shared folder | `app/service/dock-runtime.js`, `app/service/state-move.js` | Installing the package again recreates `shared/` empty, which switched the launcher off and lost its settings. They now live in `/opt/usr/home/owner/share/vetro-*-tizen55.json`; an older file is carried over once. |
| Vol keys straight to the launcher | `app/service/compat.js`, `app/service/volume-keys.js` | The service runs on Node.js 4.4, which has no `fs.constants`, so its direct write to the launcher's FIFO always failed, and every Vol step went through the root queue at about a second each. A launcher restart could also make the slow route stick for the whole run. Now `fs.constants` comes from the `constants` module, a missing FIFO is never remembered, and a refused open is retried after 2 s. |
| No self-update from upstream | `app/service/dock-runtime.js` (`upstreamUpdates: false`), `app/service/main.js` | An upstream update bundle would replace this build's service, launcher and dashboard and drop all of the above. The TU7000 build has no update key, so the dashboard shows "updates are installed with Apps2Samsung" and the service refuses any bundle. |

Details of every TU7000 behaviour (paths, keys, Home claim, opening at
power-on, launcher sounds, volume route, updates): [`docs/TU7000-VETRO.md`](docs/TU7000-VETRO.md).

## Build and install

Root comes first ([`docs/TU7000-ROOTING.md`](docs/TU7000-ROOTING.md)). Then
build the package with the TU7000 profile and install it as a signed WGT:

```sh
VETRO_TIZEN55=1 node rooting/build.cjs
```

[`docs/TU7000-SIGNING.md`](docs/TU7000-SIGNING.md) covers the certificate
profile, signing and the install. Apps2Samsung with your own Samsung
certificates also works. It reaches the TV through Vetro's **Allow SDB from
the local network** switch (Quick settings → General → Essential settings):
turn it on for the install only, then off again.

What an install does:

- the launcher and tuner settings stay (they are outside `shared/`);
- the launcher's app lists are written again, and the supervision starts the
  new launcher by itself;
- Vetro is never updated from the dashboard on this build: install each new
  build this way.

## Tests

The app has no npm runtime dependencies. Use a maintained Node.js release and
run the suites on Linux or WSL (some tests need `sqlite3`):

```sh
node app/tests/run.cjs
node rooting/tests/run.cjs
dotnet run -c Release --project dock/tests
```

`sh dock/build.sh` rebuilds the launcher (`dock/`, .NET for `netcoreapp3.0`,
Tizen 5.5's runtime) and copies it into `app/native/dock/`. What was checked,
and what could only be checked offline, is in [`docs/REPRODUCIBILITY.md`](docs/REPRODUCIBILITY.md).

## Documents

| Document | What it covers |
| --- | --- |
| [`docs/TU7000-VETRO.md`](docs/TU7000-VETRO.md) | The Tizen 5.5 profile, root integration, remote keys, Home claim, opening at power-on, launcher sounds, volume route and updates |
| [`docs/TU7000-ROOTING.md`](docs/TU7000-ROOTING.md) | The root route for this firmware, its gates and the rollback ladder |
| [`docs/TU7000-SIGNING.md`](docs/TU7000-SIGNING.md) | Certificate, signing and installing the package |
| [`docs/TU7000-OFFSETS.md`](docs/TU7000-OFFSETS.md) | Exact values for this firmware build (research data, private) |
| [`docs/REPRODUCIBILITY.md`](docs/REPRODUCIBILITY.md) | Source bases, checks that passed and hardware status |
| [`app/docs/`](app/docs) | Upstream Vetro's own guides (launcher, Debloater, Remapper, MQTT, Shards) |

For Vetro's features in general, its compatibility table and how to report a
problem, see the [upstream README](https://github.com/andrearicci93/vetro#readme).

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). In short: keep `app/`, `rooting/`,
`dock/` and `third_party/tiz0wn` apart, never commit firmware, generated WGTs,
certificates, keys, device identifiers or raw logs, and say for every change
whether it was tested on the TV, only offline, or not at all.

## Credits and licence

- **Vetro** by [andrearicci93](https://github.com/andrearicci93/vetro) and its
  contributors (MIT, [`LICENSE`](LICENSE)). The fork keeps upstream's code,
  notices and credits; Vetro's contributors are listed in the
  [upstream README](https://github.com/andrearicci93/vetro#contributors).
- **tiz0wn** by [sebastianspicker](https://github.com/sebastianspicker/tiz0wn)
  (MIT, `third_party/tiz0wn/LICENSE`).
- **Samsung TV root research** by [Chris Ritsen and contributors](https://github.com/chris-ritsen/samsung-tv-root)
  (Unlicense), as in upstream Vetro.
- **.NET runtime assemblies** in `app/native/t55` (MIT, .NET Foundation).

Provenance and licences: [`NOTICE.md`](NOTICE.md) and
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). Independent, experimental
software, provided as is and unaffiliated with Samsung or the projects above.
Generative AI and coding agents assisted development; tests and observations on
the TV define what has been verified.
