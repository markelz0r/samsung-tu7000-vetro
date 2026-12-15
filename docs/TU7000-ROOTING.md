# Rooting the UE50TU7020KXXU

> **Authorized-device research only.**
> This procedure changes a read-only system partition and can permanently break
> a television. Use it only on a device you own or are explicitly authorized to
> administer. Keep the TV and operator computer on an isolated, trusted LAN.
> Never expose the delivery server, SDB, Vetro HTTP service or root queue to the
> Internet.

This guide describes the reproducible workflow used for:

- `UE50TU7020KXXU`
- `T-KTSU2DEUC-2743.0`
- Tizen 5.5 / KantSU2 / ARMv7

It does not claim compatibility with another model or firmware. Exact values
for this build are in [`TU7000-OFFSETS.md`](TU7000-OFFSETS.md).

## What the route does

The upstream `tiz0wn` root chain uses the television's Remote PC/CIFS
credential path to execute a bounded setup script as UID 0. The setup:

1. verifies every downloaded artifact against hashes baked into the run;
2. reads the exact carrier window from `/dev/mmcblk0p19`;
3. refuses to continue unless the vendor window hash matches;
4. backs up and re-verifies the two containing blocks;
5. writes a same-length carrier patch;
6. re-reads the patch and verifies it;
7. installs a boot hook and on-demand root command agent;
8. leaves UEP enabled and does not require an account, SSH, USB persistence or
   a kernel module.

Scripts are invoked by content, for example `sh -c "$(cat FILE)"`, because UEP
refuses unsigned script paths and unsigned binaries even for UID 0.

## Prerequisites

- The exact model and firmware above.
- An official firmware archive matching the hash in `TU7000-OFFSETS.md`.
- A separately obtained, appropriately licensed firmware extraction/decryption
  tool. No firmware or decrypted image is stored here.
- Linux or WSL with Python 3.
- `shellcheck` for the complete offline root checks.
- Docker if running the optional loopback rehearsal.
- Official Tizen Studio `sdb` for the post-install session tools.
- A specific RFC1918 address for the operator computer and TV.
- A full backup of any data you cannot replace.

Do not reuse an offset from another television. Derive and validate it from the
exact official image and then confirm it on the metal.

## 1. Work offline first

From the repository root:

```sh
cd third_party/tiz0wn/exploits/tiz0wn-root
make verify
```

`make verify` must not contact a TV. It runs lint, synthetic tests, the security
checks and the loopback rehearsals. Docker-dependent checks may report a skip
when Docker is unavailable; do not treat that skip as hardware validation.

Read these upstream documents before a live run:

- `README.md`
- `LIVE-RUN-2026-10-29.md`
- `../../docs/ARCHITECTURE.md`
- `../../docs/DISCLOSURE.md`
- `../../SECURITY.md`

## 2. Validate the exact image

1. Download the official archive yourself.
2. Verify its SHA-256 against `TU7000-OFFSETS.md`.
3. Decrypt it using the documented key and a separately obtained tool.
4. Verify the decrypted image SHA-256, CRC32 and length.
5. Confirm the image length equals the live partition's sector count × 512.
6. Locate the 776-byte carrier and confirm byte offset `676835328`, block
   `1321944`.
7. Keep the decrypted image outside the repository.

The exact values are research data, not universal constants.

## 3. Build and inspect a run

Set local paths and addresses. Do not commit them.

```sh
cd third_party/tiz0wn/exploits/tiz0wn-root

PLATFORM_IMG='/absolute/path/to/platform.img'
CARRIER='tests/fixtures/bash_prompt_custom.2743.0.sh'
OFFSET='676835328'
HOST_IP='<YOUR_RFC1918_HOST_IP>'
DELIVERY_PORT='<PORT_1_TO_65535>'

python3 builder/carrier.py locate \
  --image "$PLATFORM_IMG" \
  --carrier "$CARRIER"

python3 builder/serve.py plan \
  --carrier "$CARRIER" \
  --device /dev/mmcblk0p19 \
  --offset "$OFFSET" \
  --bind "$HOST_IP" \
  --port "$DELIVERY_PORT"

python3 builder/serve.py build-run \
  --carrier "$CARRIER" \
  --device /dev/mmcblk0p19 \
  --offset "$OFFSET" \
  --bind "$HOST_IP" \
  --port "$DELIVERY_PORT" \
  --out runs/tu7000-r1

make check
```

Review the printed manifest and hashes. The expected carrier, window and patch
hashes for this firmware are in `TU7000-OFFSETS.md`. A run directory is a local
build artifact and must not be committed.

Do not add `--account`, `--password`, `--dropbear` or `--authorized-key` unless
you have separately reviewed and tested those additional block changes. The
Vetro integration does not need them.

## 4. Perform one authorized trigger

Start the hash-pinned delivery server:

```sh
python3 builder/serve.py serve \
  --run runs/tu7000-r1 \
  --bind "$HOST_IP" \
  --port "$DELIVERY_PORT" \
  --ack I-AUTHORIZE-ONE-SHOT-ROOT
```

The command prints the one-shot Remote PC credential payload. Use it once in
the television's Remote PC Shared Folder flow. Do not repeatedly submit it.
A retry is a new recorded run, not a reason to weaken a gate.

The setup must report all stages through `S8-report`, including:

- `block written and verified`
- one live root agent
- `OK; enable armed.`

Stop the delivery server after the result is known.

## 5. Verify root without changing more

Use the upstream session tooling with local environment variables:

```sh
export TV_HOST='<YOUR_TV_RFC1918_IP>'
export HOST_IP='<YOUR_HOST_RFC1918_IP>'
export SDB='/absolute/path/to/tizen-studio/tools/sdb'

live/job.sh verify-root <<'EOF'
id
cat /proc/self/attr/current
cat /opt/usr/share/tvroot/agent.pid
cat /opt/usr/share/tvroot/enable
cat /opt/usr/share/tvroot/tries
EOF
```

Expected properties:

- UID and GID are 0.
- The security context is `System::Privileged`.
- Exactly one live agent owns the recorded PID.
- `enable` exists and `tries` is `3`.
- The carrier re-read hashes to the generated patch.
- UEP remains armed.
- No account or SSH change was requested.

Do not run unrelated root commands during verification.

## 6. Prove a cold boot

Standby is not a reboot. Fully power off and unplug the TV for about 30
seconds, then reconnect power.

After the cold boot, verify:

1. `/opt/usr/share/tvroot/boot-marker` gained one new line.
2. The new line reports UID 0 and fresh uptime.
3. Exactly one root agent is alive.
4. `enable` and `tries=3` remain present.
5. The live carrier still matches the generated patch.
6. The TV reaches its normal home screen.

If the hook does not start, do not keep rebooting. Use the rollback ladder.

## 7. Rollback ladder

Use the least invasive reversal that solves the problem:

1. **Idle the on-demand agent without rebooting**

   ```sh
   touch /opt/usr/share/tvroot/cmd/disabled
   ```

   Remove the file to re-arm the agent.

2. **Disarm the boot hook**

   ```sh
   rm /opt/usr/share/tvroot/enable
   ```

   Reboot after this if boot persistence must stop.

3. **Restore the carrier**

   Invoke `/opt/usr/share/tvroot/rollback` **by content** with the recorded
   device run directory. Never invoke it as a bare script path while UEP is
   armed. Keep the original two-block backup; rollback depends on it.

4. **Firmware update**

   An OTA may replace the carrier. Treat the root state as lost, re-derive the
   offset from the new official image, and repeat every gate. Never apply the
   old offset to new firmware.

## 8. Integrate Vetro

After root is stable, follow [`TU7000-VETRO.md`](TU7000-VETRO.md). Vetro uses
the existing `tiz0wn` command queue through
`rooting/service/tiz0wn-agent.js`; it does not replace the root carrier or
weaken its recovery path.

## Safety checklist

- [ ] Exact model and firmware verified
- [ ] Official archive hash verified
- [ ] Decrypted image hash, CRC and length verified
- [ ] Live partition size equals image size
- [ ] Offset derived from this exact image
- [ ] Full vendor window hash verified on the TV
- [ ] Both blocks backed up and re-read
- [ ] Patch length and hash verified
- [ ] No account or SSH option enabled
- [ ] One trigger only
- [ ] Written window re-read
- [ ] Cold boot verified
- [ ] Rollback path and backup retained
