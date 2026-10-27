# nuci-app-openvpn: integration notes

## Route and packages

- Route: `network/openvpn` (menu group network, order 90, icon `Lock`), ACL group `nuci-app-openvpn`.
- Backend apk: `openvpn-openssl` (OpenVPN 2.7.7 on 25.12.0; `openvpn-mbedtls` is the alternative build).
  `feed/nuci-app-openvpn/Makefile`: `NUCI_APP_DEPENDS:=+openvpn-openssl`, version 0.6.0-r1.
- **Blocker found on 25.12.0 (armsr/armv8 repo, checked 2026-10-27):** both `openvpn-openssl` and `openvpn-mbedtls`
  depend on `kmod-ovpn-backports`, which no repository provides (the module package is called
  `kmod-ovpn-dco-v2`, and it provides only `kmod-ovpn-dco-v2-any`). `apk add openvpn-openssl` fails with
  "kmod-ovpn-backports (no such package)". So `apk add nuci-app-openvpn` and an Image Builder image with the app
  fail until upstream fixes the dependency. On the lab I installed the runtime dependencies
  (`apk add kmod-tun libcap-ng liblz4 liblzo2 libnl-genl200 libopenssl3`), then
  `apk fetch openvpn-openssl && apk extract --allow-untrusted --destination / openvpn-openssl-*.apk`
  (no apk database entry; the DCO module is not needed, OpenVPN falls back to user space).
  Do not add `openvpn-openssl` to `tools/imagebuilder/build.sh` PACKAGES until it resolves.

## Lab image / services

- Init script `openvpn`: never enabled at boot by the app or the spec. The package ships three disabled sample
  instances (`custom_config`, `sample_server`, `sample_client`); nothing needs to be disabled in
  `tools/qemu/files/etc/uci-defaults/99-nuci-lab` except that the service must not be enabled (it is not by default).
- `e2e/fixtures/rpcd/nuci-e2e.json`: no additions. The spec uses only `nuci.openvpn` methods and the stock
  `uci` object (root's ACL covers the app's own group).
- `tools/ubus-calls.json` (shared): add `["nuci.openvpn", "status", {}]` and `["nuci.openvpn", "files", {}]`
  to record the fixture again (the committed `docs/ubus-contracts/nuci.openvpn.json` was recorded by hand-driving
  the same calls, including `file_write`, `file_read` and `log`).
- a11y/i18n specs (shared files, not edited): add `'network/openvpn'` to `ROUTES` in `e2e/tests/a11y.spec.ts` and
  `e2e/tests/i18n.spec.ts`. Both pass for this route (light, dark, de, zh-CN). `app-openvpn.spec.ts` also
  checks the instance editor tabs, the file editor and the log dialog with axe.

## Threat model

- The ACL group `nuci-app-openvpn` is **root-equivalent**: it can write `/etc/config/openvpn`, and OpenVPN options
  such as `up`, `down`, `route_up`, `plugin`, `learn_address`, `tls_verify`, `client_connect` run commands as root
  (the init script passes `--script-security 2`). The same is true of `.ovpn`/`.conf` files. The UI does not offer those
  options, but uci can set them. Assign the group only to administrators.
- `nuci.openvpn` file methods touch only regular files directly inside `/etc/openvpn` whose name matches
  `[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(ovpn|conf|crt|cer|pem|key|crl|dh|auth|pass)` (no `/`, no `..`, no dot-files).
  Symlinks are never followed (lstat; read, write and delete refuse them). Writes go to a temp file with mode 0600
  and are renamed over the target; at most 48 KiB, no NUL bytes.
- Secrets: `file_read` works for `.ovpn`/`.conf` only and replaces the body of inline `<key>`, `<tls-auth>`,
  `<tls-crypt>`, `<tls-crypt-v2>`, `<secret>`, `<pkcs12>`, `<auth-user-pass>` and `<http-proxy-user-pass>` blocks by
  a marker; on write the marker is replaced by the old block (refused when there is none). Certificate/key files
  (`.key .crt .pem ...`) can be written, replaced and deleted but never read back; `files` lists name, size, mtime
  and a "contains keys" flag only. uci holds paths; the optional `username`/`password`/`cert_password` options are
  stored in uci as the init script requires (readable by anyone with uci read access to `openvpn`).
- `service` runs fixed argv lines (`/etc/init.d/openvpn start|stop|restart [name]`, plus enable/disable through
  `/bin/sh -c` with constant text) as a detached job; `name` must match `[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}` and be a
  uci section or an existing `/etc/openvpn/<name>.conf`. `genkey` runs `openvpn --genkey tls-crypt|secret <tmp>` with
  a validated `.key` name that does not exist yet. The status-file path from uci is only read under `/var/run`,
  `/tmp` and `/var/log`.

## Behaviour found on the router (25.12.0)

- procd reloads instances on `config.change`, which `ubus call uci commit` (the apply protocol) emits but the `uci`
  CLI does not; only instances whose generated config changed are restarted, and only while the service is running
  (the page shows a hint when enabled instances exist but the service is stopped).
- Stopping an instance is asynchronous (`term_timeout 15`); procd keeps listing a failing instance with
  `running:false` while it respawns. State comes from procd (`service list openvpn`) and syslog
  (`Initialization Sequence Completed`, `TUN/TAP device`, `net_addr_v4_add`); the server's client list comes from
  OpenVPN's status file, refreshed every 60 s unless the instance sets `option status "<path> <seconds>"`.
- `option user nobody` with `persist_tun` works (the status file is opened before privileges are dropped).

## Not verified

- No real VPN provider or remote peer; both ends ran on the same VM over 127.0.0.1 with separate tun devices
  (TLS mode, throwaway EC certificates, `dh none`). Data-channel traffic was observed through keepalives and the
  pushed route, not a throughput test. TCP, tap/bridged servers, `tls-auth`/`tls-crypt` with the UI, IPv6 and
  `.ovpn` files started by the service were not exercised end to end (the file editor was).
- Limited (non-root) users: the page honours `host.hasAccess`/`canWrite`, covered by host tests of the server side
  only, no browser test as a limited user.
- Installing via `apk add nuci-app-openvpn` on a stock image (see the blocker above).

## Text for the tables

README/AGENTS app table row:
`| OpenVPN | Network → OpenVPN | Client and server instances (uci), state per instance, start/stop/restart, files in /etc/openvpn (keys never shown) | nuci.openvpn |`

AGENTS.md §3.1 first-party objects table:
`| nuci.openvpn (openvpn) | status (instances from procd, log and status files), log, service (job), files, file_read (secrets hidden), file_write, file_delete, genkey | service list, logread, /etc/openvpn, /etc/init.d/openvpn, openvpn --genkey |`

Phase text: `nuci-app-openvpn` (`openvpn-openssl`): instances (client, server, configuration file), per-instance state and
log, start/stop/restart as a job, .ovpn/.conf editor with hidden inline keys, credential files write-only, static key
generation; e2e: a server and a client built in the UI connect over loopback with a throwaway PKI.
