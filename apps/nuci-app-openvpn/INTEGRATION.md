# nuci-app-openvpn: integration notes

## Route and packages

- Route: `network/openvpn` (menu group network, order 90, icon `Lock`), ACL group `nuci-app-openvpn`.
- Backend apk: `openvpn-openssl` (2.7.10-r1 on 25.12.7; `openvpn-mbedtls` is the alternative build).
  `feed/nuci-app-openvpn/Makefile`: `NUCI_APP_DEPENDS:=+openvpn-openssl`.
- The missing `kmod-ovpn-backports` that kept both builds from installing on 25.12.0 is in the 25.12.7 repositories;
  `apk add openvpn-openssl` works and loads the kernel's data channel (`ovpn`).

## Lab image / services

- Init script `openvpn`: installing the package enables it at boot (`S90openvpn`). The package ships three disabled
  sample instances (`custom_config`, `sample_server`, `sample_client`), so nothing runs until one is enabled.
- `e2e/fixtures/rpcd/nuci-e2e.json`: no additions. The spec uses only `nuci.openvpn` methods and the stock
  `uci` object (root's ACL covers the app's own group).
- `tools/ubus-calls.json` (shared): add `["nuci.openvpn", "status", {}]` and `["nuci.openvpn", "files", {}]`
  to record the fixture again (the committed `docs/ubus-contracts/nuci.openvpn.json` was recorded by hand-driving
  the same calls, including `file_write`, `file_read` and `log`).
- a11y/i18n specs (shared files, not edited): add `'network/openvpn'` to `ROUTES` in `e2e/tests/a11y.spec.ts` and
  `e2e/tests/i18n.spec.ts`. `app-openvpn.spec.ts` runs the shared app checks (de, zh-CN, light, dark, a read-only
  user) and checks the instance editor tabs, the file editor and the log dialog with axe.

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
- `service` runs fixed argv lines (`/etc/init.d/openvpn start|stop|restart [name]`, `enable`, `disable`) as a detached
  job; enable and disable only change the start at boot; `name` must match `[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}` and be a
  uci section or an existing `/etc/openvpn/<name>.conf`. `genkey` runs `openvpn --genkey tls-crypt|secret <tmp>` with
  a validated `.key` name that does not exist yet. The status-file path from uci is only read under `/var/run`,
  `/tmp` and `/var/log`.

## Behaviour found on the router (25.12.7, OpenVPN 2.7.10)

- procd reloads instances on `config.change`, which `ubus call uci commit` (the apply protocol) emits but the `uci`
  CLI does not; only instances whose generated config changed are restarted, and only while the service is running
  (the page shows a hint when enabled instances exist but the service is stopped).
- Stopping an instance is asynchronous (`term_timeout 15`); procd keeps listing a failing instance with
  `running:false` while it respawns. State comes from procd (`service list openvpn`) and syslog
  (`Initialization Sequence Completed`, `TUN/TAP device`, `net_addr_v4_add`); the server's client list comes from
  OpenVPN's status file, refreshed every 60 s unless the instance sets `option status "<path> <seconds>"`.
- With the kernel's data channel the log says `DCO device tun2 opened` instead of `TUN/TAP device tun2 opened`; the
  status file names peers as `udp4:127.0.0.1:54585` (`nuci.openvpn` drops the prefix) and lists the tunnel addresses
  in its routing table. `disable_dco` turns the kernel's data channel off for an instance.
- The state of an instance comes from its log lines, but the log is a small ring buffer: on a busy router the lines of
  a tunnel that came up hours ago are gone. `status` then asks the kernel: the device named by the tun descriptor in
  `/proc/<pid>/fdinfo`, or the configured `dev` with the kernel's data channel (which has no descriptor), and its
  address from `ip addr`. An unnamed device with the kernel's data channel stays "running" without an address.
- Options 2.7 no longer wants: `persist_key` is ignored (always on; the page does not offer or set it, a stored value
  stays), `compress`/`comp_lzo` only unpack what an older peer sends, `topology net30` is deprecated and the server's
  default is `subnet`, static-key mode (`secret`) is refused. `openvpn --genkey secret` still makes `tls-auth` keys.
- The init script skips a disabled instance even when it is started by name, so the page offers *Start* only for
  enabled ones.
- `option user nobody` with `persist_tun` works (the status file is opened before privileges are dropped).

## Not verified

- No real VPN provider or remote peer; both ends ran on the same VM over 127.0.0.1 with separate tun devices
  (TLS mode, throwaway EC certificates, `dh none`, kernel data channel). Data-channel traffic was observed through
  keepalives and the pushed route, not a throughput test. TCP, tap/bridged servers, `tls-auth`/`tls-crypt`/
  `tls-crypt-v2` with the UI, IPv6 and `.ovpn` files started by the service were not exercised end to end (the file
  editor was).

## Text for the tables

README/AGENTS app table row:
`| OpenVPN | Network → OpenVPN | Client and server instances (uci), state per instance, start/stop/restart, files in /etc/openvpn (keys never shown) | nuci.openvpn |`

AGENTS.md §3.1 first-party objects table:
`| nuci.openvpn (openvpn) | status (instances from procd, log and status files), log, service (job), files, file_read (secrets hidden), file_write, file_delete, genkey | service list, logread, /etc/openvpn, /etc/init.d/openvpn, openvpn --genkey |`

Phase text: `nuci-app-openvpn` (`openvpn-openssl`): instances (client, server, configuration file), per-instance state and
log, start/stop/restart as a job, .ovpn/.conf editor with hidden inline keys, credential files write-only, static key
generation; e2e: a server and a client built in the UI connect over loopback with a throwaway PKI.
