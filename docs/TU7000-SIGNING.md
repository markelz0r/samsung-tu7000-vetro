# TU7000 signing and installation

This document contains no certificate, password, DUID or LAN address. Supply
those values locally and never commit them.

## Certificate profile

The tested package used a Samsung Partner certificate profile created through
Apps2Samsung. A Public profile may work, but the Partner profile is the one
known to have installed this package successfully on the target TV.

The Apps2Samsung CLI release used for the original work was `3.3.1`, with the
publisher's SHA-256:

```text
286fc1fcd3c82a3f39a0cff90c5699818300add981bbc44b77e2d1a04289b351
```

Download the tool from its official release and verify that hash yourself. Do
not commit the executable.

## Prepare the certificate

Temporarily set the TV's Developer Mode **Host PC IP** to the operator
computer's LAN address. Use placeholders below:

```powershell
apps2samsung-cli.exe cert --prepare --tv <TV_LAN_IP> --plain
```

Complete the Samsung account approval in the browser. Do not enter the TV root,
SMB, RDP or Linux account password into the certificate page.

Verify the profile:

```powershell
apps2samsung-cli.exe cert --tv <TV_LAN_IP> --json --plain
```

The selected profile must report that its certificate exists and is usable.
Back up the certificate outside the repository.

## Build the package

Follow [`TU7000-VETRO.md`](TU7000-VETRO.md) and build with
`VETRO_TIZEN55=1`. The signing builder reads certificate paths and passwords
only from environment variables:

```sh
export VETRO_TIZEN55=1
export AUTHOR_P12='/local/path/author.p12'
export DIST_P12='/local/path/distributor.p12'
export AUTHOR_PW='<local author password>'
export DIST_PW='<local distributor password>'
export OUT='/local/path/vetro-tu7020.wgt'
node rooting/build.cjs
```

The generated WGT is a build artifact and must not be committed.

## Install

```powershell
apps2samsung-cli.exe install <LOCAL_WGT_PATH> --tv <TV_LAN_IP> --plain --yes
```

A local WGT install does not rebuild its files. Apps2Samsung signs the package
for the target TV.

After installation:

1. open Vetro once on the TV;
2. verify root is connected;
3. enable and test the launcher;
4. test ordinary keys, Home/Info and Volume;
5. set Developer Mode **Host PC IP** to `127.0.0.1`;
6. restart the TV;
7. verify the service, launcher and remote bridge return.

## Revert the Host PC IP

If the operator computer must be reachable again, set Developer Mode **Host PC
IP** back to the operator computer's LAN address through the still-reachable
Vetro root service or TV menu, then restart as required. Do not commit either
address.

## Signing boundaries

- Never commit `.p12`, `.pfx`, `.pem`, `.cer`, `.crt`, `.key` or password files.
- Never commit a package signed for one device as a universal installer.
- A differently signed or rebuilt WGT may require remove-and-reinstall.
- `VETRO_ROOT_BACKEND=tiz0wn-queue` is package-specific; a stock Vetro update
  must not replace it.
- The root carrier and its rollback are independent of package signing.
