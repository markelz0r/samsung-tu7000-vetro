# Reproducibility and validation status

This file records what was checked while preparing the private TU7000 fork. It
distinguishes product failures from missing local tooling.

## Source bases

- Vetro: upstream 0.7.6 commit `7879bd2`
- tiz0wn snapshot: upstream commit `802c4f2`
- Target: `UE50TU7020KXXU` / `T-KTSU2DEUC-2743.0`

## Checks that passed

### Targeted TU7000 changes

The following passed in WSL/Linux:

- `app/tests/plugin-keys.test.cjs`
- `app/tests/volume-keys.test.cjs`
- `app/tests/dock-runtime.test.cjs`
- `app/tests/build.test.cjs`
- `app/tests/diagnostic-firmware.test.cjs`
- `rooting/tests/tiz0wn-agent.test.cjs`
- `rooting/tests/package-boundary.test.cjs`
- the complete `node rooting/tests/run.cjs` suite: 29 test suites
- tiz0wn shell syntax for `payload/*` and `live/q.sh`
- tiz0wn Python compilation for the builder and live tools
- tiz0wn `.github/scripts/security_checks.py`
- the two changed tiz0wn content-invocation and Bash carrier tests

The Vetro application suite also passed every test reached before the local WSL
environment's missing `sqlite3` binary stopped `home-cleanup.test.cjs`.

### Native build

The launcher built for `netcoreapp3.0` with no errors. The only warning is the
expected SDK notice that .NET Core 3.0 is out of support.

The checked-in launcher DLL was rebuilt from the final `dock/src` source. Its
SHA-256 is:

```text
73fad670c720f483b73a3ed3fa2547491f9038d91bd2955fd734d4b25675138f
```

### Secret and device-data scan

The staged repository was scanned for:

- the TV DUID and the three personal LAN addresses used during development;
- local Windows/Linux user paths;
- private-key PEM headers;
- GitHub tokens;
- the known local setup passwords.

No match was found in staged content. Public verification PEM files from the
upstream tiz0wn app snapshot remain; its private archive key is excluded.

## Environment-limited checks

### Vetro application suite

The complete `node app/tests/run.cjs` run stopped at
`home-cleanup.test.cjs` because this WSL installation has no `sqlite3` command.
Earlier tests in the same run passed. Run the suite on a Linux image with
`sqlite3` installed, as the existing CI workflow does.

### Native launcher tests

On Windows, `dotnet run -c Release --project dock/tests` completed 7,287 checks
with four failures, all caused by the absence of `/bin/sh`. The failing groups
are shell-based regression tests, not launcher logic failures. Run them on
Linux or in a WSL installation with the .NET SDK.

### tiz0wn complete suite

The vendored tiz0wn suite requires `make`, `shellcheck`, `sqlite3`, Docker and
other Linux tooling. This WSL environment lacks `make`, `shellcheck` and
`sqlite3`; Docker is present but its daemon was not available for the BusyBox
rehearsals. The changed tests, Python compilation, shell syntax and security
checks were run directly and passed.

Do not report the complete tiz0wn suite as passing until it has run in its
documented Linux environment.

## Intentional update limitation

This fork is a package-only TU7000 build. Its cumulative difference from the
published 0.7.0 updater produces a legacy apply script larger than the root
agent's 64 KiB command limit.

The release and update-size tests therefore assert the intentional refusal:

- do not publish this tree as a legacy 0.7.0 self-update;
- install it as a signed WGT;
- keep the release guard active so a future change cannot silently bypass the
  limit.

The current updater's own compact apply and rollback scripts still fit.

## Hardware status

Verified on the target TV before this repository was prepared:

- persistent `tiz0wn` root queue and cold-boot recovery;
- Vetro package install and root-agent connection;
- dock startup and supervision;
- Home/Info opening Vetro;
- ordinary key forwarding;
- volume interception and pill;
- the three reversible privacy disables.

The permanent FIFO-label volume response candidate in this tree was tested as a
live label change only. It still needs a clean signed package install and cold
boot before being described as the final installed state.
