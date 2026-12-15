# TU7000 firmware key and persistence offsets

> **Research data — private repository only.**
> These values are specific to the exact model and firmware below. They are not
> interchangeable with another model, firmware revision, partition layout or
> device. Do not publish this file, a firmware image, decrypted output, or a
> built run without a separate legal and security review.
>
> Use only on a television you own or are explicitly authorized to administer.
> A wrong write can make the device unusable. The builder's hash gates are the
> safety boundary; never bypass them.

## Exact target

- Model: `UE50TU7020KXXU`
- Firmware: `T-KTSU2DEUC-2743.0`
- Platform: KantSU2, ARMv7, Tizen 5.5
- Firmware release date: `2026-07-02`
- Root filesystem partition: `/dev/mmcblk0p19`

## Official archive and decrypted image

| Item | Value |
|---|---|
| Official firmware archive SHA-256 | `beff028f71fd5ced764e5e79bf87627926650a56d7eb70390ff77d65ec346058` |
| MSD OUIT AES-128 key | `ae2117f9ec83931998781a8bc068116d` |
| Decrypted platform image length | `712,962,048` bytes |
| Live partition size | `1,708,032` sectors × `512` bytes |
| Decrypted image SHA-256 | `475d87b8da9f80b1f50a63fd03919e1e7d79b2f40616e308bdf4751a95482c70` |
| Decrypted image CRC32 | `c3919f17` |

The image length must equal the live partition size before the offset is used.
The firmware archive, decrypted image and extraction tools are **not** stored
in this repository.

## Persistence carrier

| Item | Value |
|---|---|
| Carrier path in the image | `/etc/profile.d/bash_prompt_custom.sh` |
| Carrier length | `776` bytes |
| Carrier SHA-256 | `effe97f8ec948a15962fc8a1b85a4e1e446352b8c5caae703e1ed0684425e33c` |
| Byte offset | `676,835,328` |
| 512-byte block | `1,321,944` |
| Full 1024-byte vendor window SHA-256 | `7d0f116e201ba20692cab9e34d52231fb0dbceddcf51aa2ceb2c8b2a2346b98f` |
| First vendor block SHA-256 | `1e7f42bc054fef85b2180579cba8bc562888b32521c044104c7f98e1da082b97` |
| Last vendor block SHA-256 | `3813b29fad9a7ebe502b8e0b1260e0a447f39ebbbd60f601d5010e02f99c0fd3` |
| Bytes after the 776-byte carrier | `248` zero bytes |
| Generated same-length carrier SHA-256 | `6f20fe91f56c355ec0035fb46c02076a16398f5e9286be6832691bfbb3efe2cf` |

The checked-in fixture
`third_party/tiz0wn/exploits/tiz0wn-root/tests/fixtures/bash_prompt_custom.2743.0.sh`
uses Linux LF endings and matches both the official image and the live carrier.
Do not convert it to CRLF.

## Required validation

Before any write:

1. Verify the official archive hash.
2. Decrypt only your own copy of the official archive.
3. Verify the decrypted image length and hash.
4. Locate the carrier in that image and confirm the byte offset is 512-byte aligned.
5. Read the complete two-block window from the TV.
6. Require the full-window hash to equal the value above.
7. Require both individual block hashes to match.
8. Back up both blocks, re-read the backup, and verify it before writing.
9. Build a same-length patch and verify its hash.
10. Re-read the written window and require the generated carrier hash.

The root builder performs these checks in
`third_party/tiz0wn/exploits/tiz0wn-root/payload/setup.sh`. A mismatch must
stop the run before the block write.

## What was deliberately not recorded

No TV DUID, serial number, MAC address, LAN address, account password, signing
certificate, private key, firmware image, decrypted partition, raw log or
device-specific run directory is included here.
