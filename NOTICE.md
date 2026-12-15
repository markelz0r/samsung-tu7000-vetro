# Repository notice

This repository is a private working fork for a rooted Samsung
`UE50TU7020KXXU` running `T-KTSU2DEUC-2743.0`.

## Vetro

The repository root is based on upstream Vetro 0.7.6:

- Source: https://github.com/andrearicci93/vetro
- License: MIT, see `LICENSE`
- Upstream commit used as the base: `7879bd2`

The local TU7000 changes are kept as ordinary source changes on top of that
base. Upstream names, copyright notices and third-party notices remain in
place.

## tiz0wn

`third_party/tiz0wn` is a source snapshot of:

- Source: https://github.com/sebastianspicker/tiz0wn
- License: MIT, see `third_party/tiz0wn/LICENSE`
- Upstream commit used as the base: `802c4f2`

The snapshot includes the root builder, payloads, session tools, tests and
research documents. Local TU7000 adaptations are applied on top. The upstream
private archive signing key is intentionally excluded; only its public
verification files remain.

## Samsung TV root research

Vetro's `rooting/tools/samsung-tv-root-master` remains derived from:

- Source: https://github.com/chris-ritsen/samsung-tv-root
- License: Unlicense

See `THIRD_PARTY_NOTICES.md` and the vendored license for details.

## Microsoft runtime assemblies

`app/native/t55` contains `System.Reflection.Metadata.dll` 1.8.1 and
`System.Collections.Immutable.dll` 1.7.1 from the .NET Foundation packages.
Both are MIT licensed. Their notices are stored under
`app/native/t55/licenses/`.

## Not included

No Samsung firmware, decrypted partition, generated WGT, signing certificate,
private key, account password, TV DUID, serial number, MAC address, LAN
address, raw log, device run directory or diagnostic export is included.

The exact firmware key and persistence offset are documented in
`docs/TU7000-OFFSETS.md` for private research. That file is build-specific and
must not be assumed valid for another television.
