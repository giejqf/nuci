# nuci-app-acme: integration notes

## Route and package

- Route: `system/acme` (menu group System, "Certificates", order 36, icon `ShieldCheck`).
- Package: `nuci-app-acme` 0.6.0-r1, `NUCI_APP_DEPENDS:=+acme-acmesh`.
  25.12 has no package called `acme`: `acme-acmesh` and `uacme` both
  _provide_ the virtual name `acme` (LuCI's app depends on that virtual name),
  `acme-common` (init script, `/etc/config/acme`) comes in with either. We pin
  `acme-acmesh` because the init script and hook only implement acme.sh's
  command line. `acme-acmesh-dnsapi` (1 MiB, 176 DNS providers) is **not** a
  dependency (LuCI does not depend on it either); without it the page says
  so when the DNS method is chosen. Both verified with `apk search` /
  `apk info -R` on the 25.12.0 armsr lab.

## Lab image

- Install `acme-acmesh` (and `acme-acmesh-dnsapi` if the lab image should
  offer DNS providers) in the image.
- Disable at boot in `tools/qemu/files/etc/uci-defaults/99-nuci-lab`:
  `/etc/init.d/acme disable` (apk enables it; its `start` only adds the
  nightly cron entry, there is no daemon). The spec disables it again itself.

## e2e/fixtures/rpcd/nuci-e2e.json additions (test-only ACL)

The spec sets up and cleans the router with `file.exec` (no shell). Add to
`nuci-e2e.write.file`:

```json
"/etc/init.d/acme": ["exec"],
"/usr/bin/openssl": ["exec"],
"/bin/ln": ["exec"],
"/bin/cat": ["exec"],
"/etc/ssl/certs/nuci-acme-e2e.pem": ["write"]
```

(`/bin/rm`, `/bin/mkdir` are already there.)

## Shared test files

`e2e/tests/a11y.spec.ts` and `i18n.spec.ts` ROUTES: add `system/acme`.
`tools/ubus-calls.json`: add `["nuci.acme", "status", {}]` and
`["nuci.acme", "providers", {}]` (the committed
`docs/ubus-contracts/nuci.acme.json` was recorded with them; its provider
list is trimmed to six of the 176 entries, see its `$comment`).

## What it does

- Status (nuci.acme `status`): per configured certificate: issued?, subject,
  issuer, validity, key, serial, whether a test CA issued it, which files
  exist under `/etc/ssl/acme`, failed first issuances (the package moves the
  state to `<domain>[_ecc].failed-<time>`), running instance (procd);
  certificates in `/etc/ssl/acme` no section claims are listed too;
  nightly cron entry; the package's recent log lines (tags `hook`,
  `acme-acmesh`, `acme`; the PEM acme.sh echoes is dropped).
- `providers`: acme.sh's own `dns_*_info` header of each DNS API script
  (name, site, option names; the JSON style used by newer scripts is read too).
- Jobs (`run-job`): `renew` (`/etc/init.d/acme renew`; needs an account email),
  `abort`, `schedule {enable}` (enable+start / stop+disable: the cron entry).
- The configuration is the stock `acme` uci config, staged in the host.
  Applying it also starts a renewal when procd holds the package's
  `config.change` trigger (it does after `acme start`/boot).
- Using the certificate for uhttpd is a documented hint on the page (the
  `uci set uhttpd.main.cert/key` commands); the app never edits uhttpd.

## Threat model

- `credentials` entries are **shell code**: the init script runs
  `eval procd_append_param env "$1"` on each. The page writes only
  `NAME='value'` with a plain variable name and a value without a single
  quote or control character (`src/credentials.ts`, unit tested), also for
  the few providers whose script documents no variables. Anyone who can write
  the `acme` uci config can already run code as root through that eval, so
  the ACL group `nuci-app-acme` (write: uci `acme`) is an administrator
  grant, exactly as with LuCI. It cannot be narrowed by uci-level ACLs.
- Credentials are write-only in the page: it shows which variables are saved,
  never their values. The uci `acme` config is in the _write_ group only (read
  and write), so a read-only session cannot fetch it with `uci get`; it sees
  the certificates, not the settings. An administrator's session still gets
  the whole config, because staging in the browser needs it.
  `nuci.acme` never returns credentials:
  `service list` (whose job env carries them) is read only for `running`;
  tests assert a planted secret is absent from the reply.
- Private keys are never read; only the certificate (public) is parsed.
- `renew`/`abort`/`schedule` run fixed argv through `run-job`; no input is
  used in any command line. Domain names from uci are checked against a
  strict pattern (no `..`, no slashes) before being used in a path.
- ACME validation needs the router reachable from the internet (HTTP-01) or
  DNS provider credentials; none of that is exercised by the page itself.

## Verified (armsr/armv8 lab, slot 4)

- `pnpm lint`, `check`, `test` (136 unit, all ucode tests), `build`, `size`
  (app entry 45.3 KB of 60 KB) pass.
- `e2e/tests/app-acme.spec.ts` (settings and credentials round trip
  through the UI and apply; a full issuance by the real acme.sh from a local
  ACME server with the files, validity and test-CA badge shown, a second run
  leaving the valid certificate alone, nightly schedule on/off; a run against
  Let's Encrypt's staging server that fails with the reason; a read-only user
  who is refused the configuration). a11y (light and
  dark, plus the issued state and the editor dialog) and i18n (`de`, `zh-CN`)
  for `system/acme` pass.
- SDK build (`tools/sdk/build.sh`, x86/64 SDK in docker): `nuci-app-acme-0.6.0-r1.apk`
  depends on `acme-acmesh libc nuci-base rpcd-mod-nuci` and installs the manifest
  (`/usr/share/nuci/apps/acme.json`), `index.js`, the ACL, the rpcd plugin and
  `nuci/app/acme.uc`.

## Not verified

- A certificate from a real public CA (Let's Encrypt production or staging)
  was **not** issued: the lab has no public DNS name. Verified instead: a
  full http-01 issuance with the real acme.sh against a local ACME server
  (`e2e/lib/acme-stub.ts`: RFC 8555 subset, signatures not checked, CA made
  with openssl), and a run against Let's Encrypt's real staging server
  that fails (account contact on `.example`) with the reason shown
  (skipped when the lab has no internet).
- DNS-01 issuance against a real DNS provider; TLS-ALPN-01; `standalone`
  (shown to fail on the lab as expected: uhttpd holds port 80; the
  conflict is described in the method help text); renewal failures of an
  existing certificate leave only log lines (the package records no state).
- `uacme` as a backend (the init script and hook of 25.12 do not support
  it; we depend on `acme-acmesh`).
- Real-device behaviour with a cron daemon.

## Risks

- acme.sh's `--ecc` directory naming (`<domain>_ecc`) and the `.failed-<ts>`
  convention are the package's internals; a package update could change them
  (status would then show less, nothing breaks).
- The log tail is one shared syslog window (600 lines): a noisy system may
  push older runs out.
- The `webroot` method needs the web server to serve
  `/.well-known/acme-challenge/` from `/var/run/acme/challenge`; the page
  documents it but does not configure uhttpd.

## README / AGENTS.md table lines

- Apps (README): `nuci-app-acme` | System → Certificates | ACME certificates (acme.sh) from Let's Encrypt or another CA: issue, renew, nightly schedule, DNS-01 credentials, per-certificate status.
- AGENTS.md §3.1 app objects: `nuci.acme` (acme) | `status` (certificates, files, validity, failed attempts, log, schedule), `providers` (DNS APIs of acme.sh), `renew`, `abort`, `schedule` (jobs) | `/etc/ssl/acme`, `/etc/acme`, `service list acme`, `logread`, `/etc/init.d/acme`, `dns_*_info` in `/usr/lib/acme/client/dnsapi`
- AGENTS.md scope table: `nuci-app-acme` (System → Certificates: ACME certificates).
