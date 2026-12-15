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
| AUL app/package ID | `vetrotvapp` |
| Home/Info token | `188` |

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
| `188` | Info | Opens/toggles Vetro |
| `63` | Home | Samsung fallback; Vetro window claim is preferred while interception is on |
| `66` | Mute | Vetro volume pill |
| `67` | Volume − | Vetro volume pill |
| `68` | Volume + | Vetro volume pill |

Info is also mapped to the dock FIFO `toggle` route because the standalone
host can retain forwarding nodes while its raw evdev callbacks are quiet.
Ordinary navigation, Return and Back remain native.

## Volume response candidate

The working tree includes a narrow response-time fix for the TU7000 volume
route:

1. the dock applies `User::Pkg::vetrotvapp` to its newly created FIFO before
   retaining the existing stock `*` attempt;
2. the service remembers a Tizen 5.5 direct-open `ENOENT`/`ENOTDIR` for the
   current service run, so it does not repeat a root-queue round trip on every
   press;
3. the existing root-agent and native Samsung fallbacks remain unchanged.

A live label change was tested without restarting the dock or reinstalling the
package. The permanent source/DLL candidate has **not** been installed as the
final package. Treat it as a tested-on-device candidate until a clean package
install and cold boot have been re-verified.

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

- `/opt/usr/apps/vetrotvapp/shared/vetro`
- `/opt/usr/home/owner/share/vetro-remap.json`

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
