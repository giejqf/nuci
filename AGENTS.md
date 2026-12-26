# AGENTS.md — NuCI

NuCI is a new web frontend ecosystem for OpenWrt. It replaces LuCI; it does not
build on it, depend on it, or copy its code. This file is the contract for every
human and AI agent working in this repository: what we are building, the decisions
that are already made, how the code is laid out, how to develop and test, and the
phased plan to get to a usable 0.1.

Read this file fully before touching the repo. When you change an architectural
decision, change it here first (and add an ADR under `docs/adr/`).

---

## 1. Mission and scope

**Goal.** A fast, modern, maintainable admin UI for stock OpenWrt that covers
everything a vanilla router install needs, and a clean extension model so
`nuci-app-*` packages can add pages later.

**v1 scope (vanilla pages only):**

| Group    | Pages |
|----------|-------|
| Status   | Overview, System log, Kernel log, Processes, Realtime graphs (load, traffic, wireless, connections) |
| System   | General settings (hostname, timezone, NTP), Administration (password, SSH/dropbear, uhttpd), Software (apk), Startup (init scripts, rc.local), Backup/Flash firmware, Reboot |
| Network  | Interfaces, Devices, Wireless, DHCP & DNS (dnsmasq), Hostnames, Static routes, Diagnostics (ping/traceroute/nslookup) |
| Firewall | General, Zones, Port forwards, Traffic rules, NAT rules |

**Non-goals for v1:** nuci-app-* packages (design for them, don't ship them),
mobile-native apps, themes beyond DaisyUI built-ins, non-root multi-user UX
(ACLs are respected, but no user-management UI).

**0.2 scope** (released 0.1.0 on 2026-10-12; plan in §9 Phases 7–12):

| Area | Content |
|------|---------|
| Apps | First `nuci-app-*` packages: `wireguard`, `ddns`, `upnp`, `sqm`, built on `@nuci/app-sdk` 0.2 (configuration access through the host, ADR-0004) |
| Translations | Complete `zh-CN` and `de` catalogs for core and apps, language switcher, locale-aware number/date formatting |
| Users | Non-root rpcd users with ACL group assignment and a System → Users page (changes D17, ADR-0006) |
| 0.1 limitations | Backups and firmware beyond the `/ubus` size limits (streaming handler), more interface protocols (`6in4`, `6rd`, `dslite`; WireGuard via its app), bridge VLAN filtering (DSA `bridge-vlan`) |

**Non-goals for 0.2:** apps beyond the four above, themes beyond DaisyUI
built-ins, languages beyond `en`/`zh-CN`/`de` (the catalogs stay open to
contributions), mobile-native apps.

**0.3 scope** (released 0.2.0 on 2026-10-12; plan in §9 Phases 13–14, more
phases are added as the maintainer schedules them, see §11):

| Area | Content |
|------|---------|
| CI | GitHub Actions enabled: lint/unit/build/size on every push, the e2e suite on armsr/armv8 (`ubuntu-24.04-arm`), releases from tags with the signed feed |
| Setup | First-run wizard: root password, internet connection, Wi-Fi, time zone; applied with the rollback protocol |
| Design | A UI/UX design request (`docs/design/DesignRequest.md`) is out with a designer; its results become later phases |

**0.4 scope** (scheduled 2026-10-13; 0.3 is not released separately, the
maintainer goes on to 0.4 first; plan in §9 Phases 15–19):

| Area | Content |
|------|---------|
| UX fixes | Bugs found while capturing the design-request screenshots |
| Attended sysupgrade | `nuci-app-asu`: upgrade to a newer release with the installed packages through the OpenWrt build service (`owut`), ADR-0007; a real sysupgrade test in QEMU |
| Apps | `nuci-app-nlbwmon` (traffic per client), `nuci-app-adblock` (DNS blocklists) |
| Platform | Restart the network service from the UI after a protocol is installed; transfers longer than uhttpd's `script_timeout` |

**Non-goals for 0.4:** the designer's changes (a later phase once the results
are in), further apps (banip, mwan3, acme, statistics), native arm64 builds.

**0.5 scope** (scheduled 2026-10-13 after the secret for the 0.4 release was
added; plan in §9 Phases 20–23):

| Area | Content |
|------|---------|
| Apps | `nuci-app-https-dns-proxy` (DNS over HTTPS), `nuci-app-wol` (Wake on LAN with `etherwake`), `nuci-app-frpc` (frp client), `nuci-app-minidlna` (DLNA media server), `nuci-app-uhttpd` (web server settings and its certificate). Dynamic DNS is `nuci-app-ddns` since 0.2 |

**Non-goals for 0.5:** the designer's changes, further apps (frps, banip,
mwan3, acme, statistics), native arm64 builds.

**Hard rule:** no LuCI runtime dependency. Not `luci-base`, not `rpcd-mod-luci`,
not the `luci` ubus object, not LuCI's JS. Reading LuCI source to learn ubus/uci
semantics is fine; copying code is not.

---

## 2. Locked decisions

| # | Decision | Choice | Why |
|---|----------|--------|-----|
| D1 | Backend transport | **ubus JSON-RPC via `uhttpd-mod-ubus` + `rpcd`** at `/ubus` | Stock OpenWrt plumbing, no new daemon, ACL model already exists |
| D2 | Custom server logic | **ucode plugins for rpcd** (`rpcd-mod-ucode`), exposed as `nuci.*` ubus objects | Zero compile step, tiny footprint, first-class ubus/uci bindings |
| D3 | Frontend | **Vite + Svelte 5 (runes), TypeScript strict, no SvelteKit** | Static SPA, no server rendering, hash routing works under uhttpd without rewrites |
| D4 | UI kit | **Tailwind v4 + DaisyUI v5 + `@lucide/svelte`** | As requested |
| D5 | Primary target | **OpenWrt 25.12 (apk)**; 24.10 is EOL and not supported | 25.12 is current stable; apk is the package manager |
| D6 | Routing | In-house hash router (`#/network/interfaces`), lazy-loaded page chunks | Manifest-driven routing is needed for apps anyway; avoids SPA fallback config |
| D7 | Serving path | Static assets in `/www/nuci/`, served at `http://router/nuci/` | Coexists with LuCI if present; optional `/` redirect when it is not |
| D8 | Package manager (JS) | **pnpm** workspaces, Node 22 LTS | Monorepo |
| D9 | Tests | **Vitest** (unit/component), **Playwright** (e2e against QEMU), ucode tests run with host `ucode` | |
| D10 | e2e platform | **QEMU x86/64** first; `armsr/armv8` second | Fastest to boot, official images, no emulation overhead on x86 hosts |
| D11 | Session storage | ubus session token in `sessionStorage`, never in a cookie | Not sent cross-site → no CSRF surface; cleared on tab close |
| D12 | i18n | Key-based from day one (`t('network.interfaces.title')`), English is the source | Retrofitting i18n is expensive |
| D13 | License | **Apache-2.0** (SPDX header in every source file) | Permissive for nuci-app-* authors; same as LuCI |
| D14 | Hosting/CI | **GitHub + GitHub Actions**; e2e on hosted runners with TCG, self-hosted KVM runner optional later | |
| D15 | Theme | DaisyUI themes named `light`/`dark` carrying the NuCI palette (ADR-0008; stock DaisyUI colours before that), follow system preference, user override persisted in `localStorage` | |
| D16 | `/` takeover | **Yes.** `nuci-base` installs `/www/index.html` redirecting to `/nuci/` when no LuCI is detected, guarded by `uci nuci.main.root_redirect` (default `1`) | |
| D17 | Users | **Root plus optional limited users** (amended by ADR-0006 for 0.2): System → Users manages NuCI logins (system account without shell + rpcd login with ACL groups) through `nuci.users`; root is never modified there. 0.1 was root only | |
| D18 | Realtime transport | **Server-Sent Events** from a ucode handler at `/nuci/events` (`uhttpd-mod-ucode`), with automatic fallback to ubus polling when `EventSource` fails | Live graphs/logs without per-request overhead; polling stays as the safety net. Viability confirmed by ADR-0001 (bounded streams) |
| D19 | Target packages (25.12) | `uhttpd-mod-ubus`, `uhttpd-mod-ucode`, `rpcd-mod-ucode`, `rpcd-mod-file`, `rpcd-mod-iwinfo`, `rpcd-mod-rpcsys`, `ucode-mod-{fs,ubus,uci,uloop}`, pinned in `tools/qemu/packages.txt` | Verified on 25.12.0 in Phase 0. The stock release image ships LuCI; the lab removes it after installing these |

Open questions are listed in §11; everything above is settled unless an ADR
changes it.

---

## 3. Architecture

### 3.1 Runtime topology (on the router)

```
Browser (NuCI SPA)
   │  GET /nuci/*             static files (hashed assets, index.html)
   │  POST /ubus              JSON-RPC 2.0, session token in params
   │  GET /nuci/events?sid=…  text/event-stream (SSE) for realtime data
   ▼
uhttpd ─┬─mod-ubus──▶  ubus  ──▶  rpcd  ──▶  stock objects:  uci, session, system,
        │                          │                           file, rc, iwinfo,
        │                          │                           network.*, log, dhcp
        │                          └──rpcd-mod-ucode──▶  nuci.* objects
        │                                                 (/usr/share/rpcd/ucode/nuci-*.uc)
        └─mod-ucode──▶  /usr/share/nuci/events.uc   SSE handler: validates sid via
                     │                              session.access, then streams
                     │                              stats/log events every N seconds
                     ├─▶ /usr/share/nuci/probe.uc   apply probe (ADR-0002)
                     └─▶ /usr/share/nuci/transfer.uc streaming backup/restore/firmware
                                                    transfers past the /ubus limits (ADR-0005)
ACLs: /usr/share/rpcd/acl.d/nuci-*.json
```

**SSE handler (D18, ADR-0001).** `events.uc` runs under `uhttpd-mod-ucode`, authenticates
the `sid` query parameter with `session.access` (scope `nuci-events`, object =
stream name), subscribes the client to named streams (`stats`, `syslog`,
`kernlog`, `conntrack`, `wifi`) and writes `event:`/`data:` frames on a timer,
reusing the same collectors as `nuci.status`. Pinned in Phase 0 (ADR-0001):
uhttpd compiles handlers in **template mode** (wrap the code in `{% %}`);
`script_timeout` is global and absolute (SIGKILL), so instead of raising it
every stream ends itself before `script_timeout - 5` s (or
`nuci.main.sse_lifetime`) with an `end` event and the client reconnects; each
stream holds one `max_requests` slot, so `nuci-base` raises `max_requests` to 6
and lifts uhttpd's limit per address (`max_requests_per_source` 0 when unset),
the handler refuses a stream with 503 unless two slots stay free for
`/nuci/probe` and `/nuci/transfer` (that window polls), and the client keeps one
EventSource per visible tab; uhttpd kills the handler
when the client disconnects, so it never pins a worker.

**Stock ubus objects we rely on** (verify method lists on the target with
`ubus -v list`):

- `session` — `login`, `access`, `destroy`, `list`
- `uci` — `get`, `set`, `add`, `delete`, `rename`, `order`, `changes`, `revert`, `commit`, `apply` (with `rollback`), `confirm`, `rollback`, `configs`
- `system` — `board`, `info`, `reboot`, `validate_firmware_image`, `sysupgrade`
- `file` — `read`, `write`, `list`, `stat`, `remove`, `exec` (ACL-restricted by path)
- `rc` — `list`, `init`
- `network.interface`, `network.device` — `dump`/`status`; `network.interface.<name>` `up`/`down`/`renew`
- `network.wireless` — netifd rejects the `ubus_rpc_session` argument uhttpd
  adds to every call (INVALID_ARGUMENT), so the browser reads radio status
  through `nuci.wifi status`
- `iwinfo` — `info`, `scan`, `assoclist`, `freqlist`, `countrylist` (needs `rpcd-mod-iwinfo`)
- `log` — `read` (logd)
- `dhcp` — `ipv6leases` (odhcpd; 25.12 ships `odhcpd-ipv6only`, IPv4 leases
  come from dnsmasq's lease file via `nuci.dhcp`)
- `network.wireless` is absent on devices without radios; treat "not found"
  as "no wireless".
- `network` — `get_proto_handlers` lists the installed netifd protocols with
  their option schemas; the UI offers only those (Phase 8). New handlers are
  loaded when netifd starts.

**`nuci.*` ucode objects** fill the gaps LuCI covers with `rpcd-mod-luci`:

| Object | Methods | Backing |
|--------|---------|---------|
| `nuci.status` | `realtime` (load, mem, per-iface rx/tx counters, conntrack count), `processes`, `kernel_log` (`after` cursor), `conntrack`, `conntrack_summary`, `signal` | `/proc`, `dmesg`, `/proc/net/nf_conntrack`, `kill` |
| `nuci.system` | `timezones`, `localtime`, `set_localtime`, `leds`, `block_devices`, `mount_points`, `usb_devices`, `backup_create`, `backup_status`, `backup_restore`, `setup_status` | bundled zone table (`tools/gen-zoneinfo.mjs`; 25.12 has no `/usr/share/zoneinfo`), `/sys`, `block info` when block-mount is installed, `df` |
| `nuci.dhcp` | `leases` (merged dnsmasq `/tmp/dhcp.leases` + odhcpd), `hosts` | files + ubus |
| `nuci.pkg` | `list_installed`, `list_available`, `search`, `lists`, `update`, `add`, `del`, `info`, `job_status` | `apk query --format json`; changes run as detached jobs (`run-job`) with a status dir |
| `nuci.diag` | `ping`, `traceroute`, `nslookup` (bounded args), `status` (output, polled) | busybox tools as a detached job |
| `nuci.wifi` | `status` (netifd radio status), `assoc_list_enriched` (iwinfo + hostnames), `scan` wrapper (AP-only radios: `iw … scan ap-force`; idle radios: temporary managed interface) | `iwinfo` via deferred calls, `iw`, `nuci.dhcp` |
| `nuci.apps` | `list` (installed nuci-app manifests) | `/usr/share/nuci/apps/*.json` |
| `nuci.users` | `list`, `groups`, `create`, `update`, `set_password`, `delete` (ADR-0006) | `/etc/passwd`, `/etc/shadow`, busybox `passwd` via stdin, uci `rpcd` |
| `nuci.network` | `protocols` (protocol handlers installed since netifd started, by ctime), `restart` (job) | `/lib/netifd/proto`, `/proc/<netifd>/stat`, `/etc/init.d/network restart` |

First-party apps ship their own objects (plugin + lib + ACL inside
`apps/nuci-app-<id>/rpcd/`, typed wrappers in the app's `src/api.ts`):

| Object (app) | Methods | Backing |
|--------|---------|---------|
| `nuci.wireguard` (wireguard) | `status` (no private keys; preshared keys as a flag), `genkey` (with its public key), `genpsk` | `wg show all dump`, `wg genkey/genpsk/pubkey` (key on stdin) |
| `nuci.ddns` (ddns) | `providers`, `status`, `log`, `update` (job: `/etc/init.d/ddns restart`), `update_status` | `/usr/share/ddns/{default,custom}`, `/var/run/ddns`, `/var/log/ddns` |
| `nuci.upnp` (upnp) | `status` (procd state, active mappings) | `service list`, miniupnpd lease file |
| `nuci.sqm` (sqm) | `status` (root qdiscs egress/ingress) | `tc -s qdisc` on the device and `ifb4<dev>` |
| `nuci.asu` (asu) | `status` (job + summary of the last check), `check`, `download`, `install` (jobs) | `owut dump`/`check`/`download`/`install` via `/usr/libexec/nuci/asu` (ADR-0007) |
| `nuci.nlbwmon` (nlbwmon) | `periods`, `data` (per client by MAC with host names, per protocol; optional `period`) | `nlbw -c list`, `nlbw -c json -g mac,ip,layer7`, `nuci.dhcp` hosts |
| `nuci.crowdsec-bouncer` (crowdsec-firewall-bouncer) | `status` (procd, boot, bounded terse kernel counters/sets), `service` | native bouncer and nftables; app-owned generated controller preserves native jail, quotes YAML, verifies TLS by default and honors per-hook switches |
| `nuci.coovachilli` (coovachilli) | `status` (instances and bounded clients), `service`, `client` (authorize/logout jobs) | native chilli init and command socket; optional NuCI up/down hooks own early nft guest-device guards; TUN zone policy stays explicit |
| `nuci.commands` (commands) | `status`, `run` (committed command ID and optional argv) | `/etc/config/nuci_commands`, root-owned executables, bounded detached jobs; separate manage/run ACLs (ADR-0011), authenticated only |
| `nuci.cloudflared` (cloudflared) | `status` (process, boot, validation and job completion), `service` (jobs) | native cloudflared init, procd, UCI; credentials and logs omitted |
| `nuci.clamav` (clamav) | `status` (scanner/updater/milter, database files and jobs), `service`, `scan`, `update`, `report` | native ClamAV tools, procd, UCI |
| `nuci.chrony` (chrony) | `status` (tracking, sources and statistics), `service` (jobs), `report` (generated config or log) | native chronyc CSV reports, procd, `/etc/config/chrony` |
| `nuci.bmx7` (bmx7) | `status` (node, interfaces, links and originators), `service` (jobs), `report` (bounded log) | native BMX7 JSON plugin, procd, `/etc/config/bmx7` |
| `nuci.bcp38` (bcp38) | `status` (active nftables sets, hooks and counters), `service` (fixed rebuild/stop/boot jobs) | native `/usr/lib/bcp38/run.sh`, nftables JSON, `/etc/config/bcp38` |
| `nuci.babeld` (babeld) | `status` (daemon, neighbors, routes and redistributed prefixes), `service` (job), `report` (bounded service log) | native Babeld ubus methods and procd |
| `nuci.aria2` (aria2) | `status` (instances, directories, settings validity), `service` (job), `report` (bounded, redacted generated config/session and service/download logs) | aria2 procd instances, generated files under each configuration directory, dedicated aria2 log files, logread |
| `nuci.apinger` (apinger) | `status` (instances, ICMP reports, settings validity), `service` (job), `history` (bounded RRD samples for a configured target) | Apinger, procd, `/var/run/apinger-*.status`, `/apinger/rrd`, `rrdtool1` |
| `nuci.antiblock` (antiblock) | `status` (listener, devices, service/job state, statistics, host routes), `service` (job), `report` (bounded log/statistics), `domains`, `write_domains` (dedicated managed lists) | AntiBlock, procd, `/proc/net/route`, `/etc/antiblock`, `/tmp/antiblock` |
| `nuci.advanced-reboot` (advanced-reboot) | `status` (device, banks, image labels, jobs), `inspect` (bounded image metadata job), `select` (confirmed, guarded bank switch), `reboot`, `poweroff` (confirmed jobs) | known device facts, `/proc/mtd`, U-Boot/system environments, bootconfig/selector bytes, stock flash tools, SquashFS reader |
| `nuci.adguardhome` (adguardhome) | `status` (procd state and job), `service` (job) | `service list`, `/etc/init.d/adguardhome` |
| `nuci.adblock-fast` (adblock-fast) | `status` (procd data, jobs), `service` (job, including bounded pause), `check` (validated domain, job) | `service list`, `/etc/init.d/adblock-fast`; the `nuci-adblock-fast` service loads or unloads the lists after an apply |
| `nuci.adblock` (adblock) | `status`, `feeds`, `lists`, `set_list` (allow/block list, then reload), `run` (reload/restart/suspend/resume), `search` (jobs) | `/var/run/adblock/adblock.runtime.json`, `/etc/adblock/*`, `/etc/init.d/adblock` |
| `nuci.https-dns-proxy` (https-dns-proxy) | `status` (instances from procd, dnsmasq servers), `service` (start/stop/restart/enable/disable, job) | `service list`, uci `dhcp`, `/etc/init.d/https-dns-proxy` |
| `nuci.wol` (wol) | `interfaces` (Ethernet-type devices), `wake` (MAC, interface, broadcast, SecureOn password) | `/sys/class/net`, `etherwake` |
| `nuci.frps` (frps) | `status` (procd state and job), `service` (start/stop/restart/enable/disable, job) | `service list`, `/etc/rc.d`, `/etc/init.d/frps` |
| `nuci.frpc` (frpc) | `status` (procd, proxies from frpc's admin API, log), `service` (job) | `service list`, `http://127.0.0.1:<admin_port>/api/status`, `logread`, `/etc/init.d/frpc` |
| `nuci.minidlna` (minidlna) | `status` (library counts, players), `rescan` (job: stop, drop the database, start), `service` (job) | minidlna's status page, `/etc/init.d/minidlna` |
| `nuci.uhttpd` (uhttpd) | `status` (listeners from procd, certificate details, generator), `regenerate` (job) | `service list`, X.509 reader over `/etc/uhttpd.crt`, `/etc/init.d/uhttpd` |
| `nuci.filebrowser` (filebrowser) | `list`, `stat`, `read`, `upload_begin/chunk/finish/abort`, `mkdir`, `rename`, `remove` | bounded privileged filesystem access and session-owned atomic binary transfers (ADR-0013) |
| `nuci.filemanager` (filemanager) | shared browser/transfer methods, `accounts`, `edit_begin`, `properties`, `duplicate`, `copy_status`, `copy_cancel` | shared File Browser policy, timed descriptor-checked metadata writes and detached recursive copies (ADR-0014) |
| `nuci.fwknopd` (fwknopd) | `status`, `service`, `genkey`, `custom`, `qr` | native fwknopd procd/UCI, bounded access-file projection and private timed qrencode SVG output; marker makes applied key changes effective |
| `nuci.hd-idle` (hd-idle) | `status`, `service` | native foreground hd-idle/UCI/procd, bounded sysfs device metadata and /proc/diskstats sector counters without power queries |
| `nuci.lxc` (lxc) | `status`, `details`, `catalog`, `create`, `action`, `config_get`, `config_set` | native LXC tools, detached catalog and lifecycle jobs, root-only native configuration edits |
| `nuci.mosquitto` (mosquitto) | `status`, `service` | native Mosquitto 2.0 via thin umask-077 rc.common adapter (ADR-0017 pattern), key-free status and detached service jobs |
| `nuci.natmap` (natmap) | `status`, `service` | native natmap procd instances, bounded per-PID `/var/run/natmap` JSON mapping reads and detached service jobs |
| `nuci.nextdns` (nextdns) | `status`, `log`, `service` | native NextDNS procd state, bounded `logread -e nextdns` lines and detached service jobs; the `nuci-nextdns` service restarts a running NextDNS after an apply |
| `nuci.nut` (nut) | `status`, `service` | native NUT 2.8.4 procd state, `/lib/nut` drivers, live `upsc` telemetry and detached server/monitor/cgi jobs |
| `nuci.ocserv` (ocserv) | `status`, `template`, `write_template`, `service`, `disconnect`, `hash_password` | native ocserv 1.4.1 procd/occtl/ocpasswd, public CA PEM, bounded mode-0600 template editor and detached service jobs |
| `nuci.olsr` (olsr) | `status`, `info`, `service` | native olsrd/olsrd6 procd state, jsoninfo loopback queries, nameservice hosts lookup and detached per-daemon jobs |
| `nuci.olsr-services` (olsr-services) | `list` | read-only parser for olsrd/olsrd6 nameservice `services_file` with symlink refusal |
| `nuci.olsr-viz` (olsr-viz) | `graph` | read-only structured parser over loopback `olsrd_txtinfo` `/all` for SVG mesh topology |
| `nuci.omcproxy` (omcproxy) | `status`, `service` | native omcproxy procd state, active proxy command rules, logical network list and detached service jobs |
| `nuci.openwisp` (openwisp) | `status`, `service` | native openwisp-config procd state (command-line secrets omitted), network/device lists and detached service jobs |
| `nuci.openlist` (openlist) | `status` (`allowed`: an administrator exists), `log`, `setup`, `service` | native openlist procd state and data directory; a fresh OpenList lets the first visitor create the administrator, `setup` does that from NuCI; the `nuci-openlist` service restarts a running OpenList after an apply, which the stock reload does not |
| `nuci.p910nd` (p910nd) | `status`, `service` | native p910nd procd instances, `/dev/lp*` + `/dev/usb/lp*` discovery, interface addresses and detached service jobs |
| `nuci.pagekitec` (pagekitec) | `status`, `service` | native pagekitec procd state (command-line secrets omitted), sanitized `/tmp/pagekite.status.json` summary and detached service jobs |
| `nuci.privoxy` (privoxy) | `status`, `log`, `service` | native privoxy 4.0.0 pidfile+`/proc` check, bounded symlink-safe log tail only from `/var/log`, `/tmp` or `/mnt` and detached service jobs |
| `nuci.qos` (qos) | `status`, `service` | native qos-scripts `/usr/bin/qos-start`/`qos-stop`, DHCP host hints, active `tc qdisc` summary and detached jobs |
| `nuci.qosify` (qosify) | `status`, `rules`, `write_rules`, `service` | native qosify procd/ubus status/stats/dump (2s timeout, skipped while job runs), symlink-safe `/etc/qosify/00-defaults.conf` editor and detached jobs |
| `nuci.radicale3` (radicale3) | `status`, `encrypt`, `service` | native radicale3 procd state, `/lib/apk/db/installed` capability detection, direct `/usr/libexec/rpcd/rad3-enc` pipe (no rpcd re-entrancy) and detached jobs |
| `nuci.rp-pppoe-server` (rp-pppoe-server) | `status`, `service` | native pppoe-server procd state, logical network enumeration and detached jobs (the feeds have no pppoe-relay) |
| `nuci.rustdesk-server` (rustdesk-server) | `status`, `log`, `service`, `regenerate_key` | app-owned procd init/wrappers for hbbs/hbbr, public-key-only reader, symlink-safe keypair rotation, bounded `logread` and detached jobs |
| `nuci.samba4` (samba4) | `status`, `template`, `write_template`, `service` | native samba4-server procd/`smbd -V`, symlink-safe `/etc/samba/smb.conf.template` editor and detached jobs |
| `nuci.ser2net` (ser2net) | `status`, `service` | native ser2net procd state, `/dev/tty*` and `/sys/class/leds` discovery and detached jobs |
| `nuci.sfp-info` (sfp-info) | `list` | read-only `ethtool --json -m` scanner over physical `/sys/class/net/*/device` interfaces with SFP/QSFP DOM telemetry |
| `nuci.smartdns` (smartdns) | `status`, `get_file`, `write_file`, `service` | native smartdns procd/dnsmasq-forward state, allowlisted symlink-safe `/etc/smartdns/*` editors and detached service/updatefiles jobs |
| `nuci.snmpd` (snmpd) | `status`, `mib`, `service` | native snmpd procd/SSL-variant state, symlink-safe `/usr/share/snmp/mibs` reader and detached service jobs; the `nuci-snmpd` service restarts a running snmpd after an apply |
| `nuci.softether` (softether) | `status`, `account`, `nic_create`, `nic_delete`, `service` | native `softethervpn5-client` procd state, live `vpncmd` CSV account/session/NIC management (one asynchronous run for the whole status) and detached service jobs |
| `nuci.squid` (squid) | `status`, `get_file`, `write_file`, `service` | native squid procd/`squid -v` capability detection, symlink-safe `/etc/squid/*` editors and detached service jobs |
| `nuci.sshtunnel` (sshtunnel) | `status`, `generate_key`, `service` | native sshtunnel procd instances, public-key-only `/root/.ssh` discovery, safe ED25519 keygen, `known_hosts` and detached service jobs |
| `nuci.strongswan-swanctl` (strongswan-swanctl) | `status`, `service` | native swanctl/charon procd state, live `swanmon` VICI JSON telemetry (`version`, `stats`, `list-sas`) and detached service jobs; the `nuci-swanctl` service makes `/var/swanctl` 0700 before the generator writes pre-shared keys there |
| `nuci.tailscale-community` (tailscale-community) | `status`, `login_url`, `apply_prefs`, `action`, `service` | native tailscaled procd state; every CLI call runs through `/usr/libexec/nuci/tailscale-cli`, which limits its time (rpcd is single-threaded); the sign-in address needs write access; validated `tailscale set`/up/down/logout and detached service jobs |
| `nuci.tinyproxy` (tinyproxy) | `status`, `service` | native tinyproxy procd state, structured loopback statistics parser (no raw HTML) and detached service jobs |
| `nuci.tor` (tor) | `status`, `get_custom`, `write_custom`, `service` | native tor/tor-hs procd state, `.onion` hostname discovery, symlink-safe `/etc/tor/torrc_custom` editor and detached jobs |
| `nuci.transmission` (transmission) | `status`, `service` | native transmission-daemon procd state, web UI/RPC port detection and detached service jobs |
| `nuci.travelmate` (travelmate) | `status`, `log`, `service` | native travelmate procd state, `/tmp/trm_runtime.json`, bounded `logread` and detached jobs; the page stages the uplink interface itself, native setup would commit network and firewall outside the rollback protocol |
| `nuci.ttyd` (ttyd) | `status`, `service` | native ttyd procd multi-instance state and detached service jobs |
| `nuci.udpxy` (udpxy) | `status`, `service` | native udpxy procd multi-instance state and detached service jobs |
| `nuci.unbound` (unbound) | `status`, `service`, `stats`, `read_file`, `write_file` | native unbound procd state, bounded unbound-control stats/logs, symlink-safe config file editor and detached jobs |
| `nuci.usteer` (usteer) | `status`, `service` | live usteer ubus local/remote/client/config snapshot, procd state and detached service jobs |
| `nuci.ustreamer` (ustreamer) | `status`, `service` | native ustreamer version, V4L2 device discovery, procd state and detached service jobs |
| `nuci.v2raya` (v2raya) | `status`, `log`, `service` | native v2raya procd state, symlink-safe bounded log tail and detached service jobs |
| `nuci.vnstat2` (vnstat2) | `status`, `traffic`, `graph`, `remove_iface`, `reset_iface`, `service` | native vnstat2 JSON statistics, vnstati base64 PNG graph renderer, DB maintenance and detached jobs |
| `nuci.watchcat` (watchcat) | `status`, `service` | native watchcat procd multi-instance state and detached service jobs |
| `nuci.weechat` (weechat) | `status`, `cert_status`, `generate_cert`, `service` | native weechat-headless procd state, version, key-free TLS cert inspection/EC P-256 generation and detached jobs |
| `nuci.wifihistory` (wifihistory) | `status`, `poll` (job), `clear`, `service` | app-owned procd collector (`/etc/init.d/nuci-wifihistory`, `/usr/libexec/nuci/wifihistory-poll`) via `iwinfo` (served by rpcd, so never called from a method) + `/tmp/dhcp.leases`, newest 500 stations in memory |
| `nuci.wifischedule` (wifischedule) | `status`, `action` | native `wifischedule` (`/usr/bin/wifi_schedule.sh`), `/etc/crontabs/root` entries, bounded `/var/log/wifi_schedule.log` tail and detached jobs; the `nuci-wifischedule` service writes the cron entries and switches the radios after an apply |
| `nuci.xfrpc` (xfrpc) | `status`, `service` | native `xfrpc` procd state, version, redacted `/var/etc/xfrpc.ini` preview and detached jobs |
| `nuci.xinetd` (xinetd) | `status`, `service` | native `xinetd` procd state, `/etc/xinetd.d/*` drop-in inspection and detached jobs |

Findings that shape the apps (25.12.0): netifd loads protocol handlers
(`/lib/netifd/proto/*.sh`) only at start, so a protocol installed later is
unknown until the network service restarts (pages check
`get_proto_handlers`; the Interfaces page offers the restart through
`nuci.network`, which finds such handlers by ctime: apk keeps the
package's mtime); netifd applies WireGuard peers only when
the interface is set up, so `nuci-app-wireguard` ships a procd service whose
`network` reload trigger re-runs `ifup` for tunnels whose running peers differ
from the config; miniupnpd refuses all mappings while the WAN address is
private unless `upnpd.config.external_ip` is set. nlbwmon does not count connections
whose two ends are both in its local networks (a client talking to the
router itself); adblock has no reload trigger for its own config, so
`nuci-app-adblock` ships a procd service (`nuci-adblock`) that reloads it
after an apply; dnsmasq host and `address=` records win over adblock's
`local=` entries for the same name (a more specific subdomain is blocked).
Adblock's own lists are files, saved directly (not staged). dnsmasq answers
`.test`, `.lan`, `.local` and similar names itself and drops answers in
private and TEST-NET ranges (rebind protection), so DNS tests use other
names and addresses. https-dns-proxy rewrites dnsmasq's `server` list in
uci while it runs and restores it on stop; frpc's init script writes INI
(deprecated by frp, still accepted in 0.66); minidlna indexes JPEG pictures
only; procd keeps a disabled service's reload trigger only from boot (a
manual `stop` removes it, so an apply no longer starts it). procd also keeps
a process whose command line did not change: when the init script only
rewrites a file, an apply does not reach the daemon. The app then needs a
`nuci-<name>` service that restarts it if it runs (snmpd, NextDNS, OpenList,
Chrony, fwknopd) or says that a restart is needed (Transmission, csshnpd).
rpcd runs with
`-t 30`: a `file exec` call is killed after 30 s, so anything slow runs as a
job (see ADR-0007 for owut). The probe also checks uhttpd's committed
listeners (ADR-0002 amendment), so `uhttpd` changes get the rollback
protocol's full protection.
| `nuci.firewall` | `preview` (`fw4 -q print` of the saved config), `ruleset` (`nft list ruleset`); output bounded to 512 KiB with a `truncated` flag | `fw4`, `nft` |

Rules for ucode plugins:

- One file per object: `rpcd/ucode/nuci-<name>.uc`. Keep them pure functions over
  ubus/uci/fs; no shell string interpolation of user input, ever. Use argv arrays
  with `fs.popen`/`system([...])` and validate args against an allowlist.
- Every method declares `args` with types so rpcd validates input.
- Return a `UBUS_STATUS_*` integer on error, never a free-form string.
- rpcd is single-threaded and hosts `session`, `uci`, `file`, `rc`, `iwinfo`,
  `rpc-sys` and every `nuci.*` object. A *synchronous* ubus call from a plugin
  to any of them deadlocks until the timeout and stalls all other requests:
  use `conn.defer()` and return the deferred (see `nuci-wifi.uc`). Anything
  slow (apk, sysupgrade, ping) runs as a detached job (`run-job`).

**ACLs.** `rpcd/acl.d/nuci-base.json` grants the minimum `read`/`write` sets for
the v1 pages (ubus objects/methods, uci configs, file paths). Root gets `*` from
`/etc/config/rpcd` by default; non-root users get only what the ACL lists. The
frontend asks `session.access` on login and hides what the user can't do.

### 3.2 Frontend layering

```
apps/web                      the SPA: shell, routing, pages for v1 groups
  └─ uses
packages/ui                   NuCI component library (DaisyUI-styled, uci-aware)
packages/uci                  UCI model: staged changes, diff/review, commit/apply/rollback
packages/rpc                  ubus JSON-RPC client: session, batching, typed object wrappers
packages/i18n                 message catalogs + t()
packages/app-sdk              public API for nuci-app-*: manifest schema, registerPage(), HostContext
packages/app-kit              building apps with Svelte + @nuci/ui against HostContext (ADR-0004)
apps/nuci-app-<id>            first-party apps (UI, manifest, optional rpcd plugin + ACL)
```

- `@nuci/rpc` — `call(object, method, args)`, batching of concurrent calls into
  one JSON-RPC array, auto re-login on `UBUS_STATUS_PERMISSION_DENIED` with an
  expired session, typed wrappers (`rpc.uci.get(...)`, `rpc.system.board()`),
  `list()` with ACL-aware capability detection. No Svelte imports here.
- `@nuci/uci` — the heart of the system. A client-side mirror of relevant uci
  configs, a staging layer (`set/add/delete` are local until *Save*), a change
  review view (what LuCI calls "unsaved changes"), and the apply protocol
  (ADR-0002): *Save* pushes staged edits into the session's uci delta
  (`uci.set/add/delete/...`), then `uci.apply {rollback: true, timeout: 90}`
  (which snapshots and commits that delta) → hold-off → probe until it has
  stayed good for a settle window (10 s for network/wireless/firewall/dhcp/uhttpd/babeld and app-declared connectivity configs) →
  `uci.confirm`; without a confirm the router rolls back automatically. Never
  call `uci.commit` first: it would leave nothing to roll back. Svelte 5 stores
  (`$state`) wrap this for the UI.
- `@nuci/ui` — `<Page>`, `<Section>`, `<Form>` + field components
  (`<TextField>`, `<Select>`, `<Toggle>`, `<ListField>`, `<DynamicList>`),
  `<DataTable>`, `<Tabs>`, `<Modal>`, `<Toast>`, `<ApplyBar>`. Fields can bind
  directly to a uci option: `<TextField uci="network.lan.ipaddr" />`.
  It owns every control (ADR-0018): pages and apps use `<Button>`, `<Badge>`,
  `<Alert>`, `<Fields>`, `<ServiceControls>` and so on, never raw elements with
  component classes.
  Icons: `@lucide/svelte` only; no other icon packs.
- `apps/web` — shell (`<Sidebar>`, `<Topbar>`, theme switch), login, route table,
  v1 pages. Pages are thin: they compose `@nuci/ui` + `@nuci/uci` + `@nuci/rpc`.
  Each page group is a lazy chunk (`import('./pages/network/Interfaces.svelte')`).
- `@nuci/app-sdk` — the public contract for `nuci-app-*`. Defines the
  manifest (`/usr/share/nuci/apps/<id>.json`: id, title, icon, menu placement,
  entry ES module under `/www/nuci/apps/<id>/`, required ACLs),
  `registerPage()` and `HostContext`. The core loads manifests from
  `nuci.apps list` after login and mounts app pages into the router. Keep its
  surface small; semver-public since 0.1. SDK 0.5.0 adds optional manifest
  `connectivityConfigs` (up to 32 UCI config names, ADR-0009), so app-owned
  routing/firewall settings use the existing 10 s apply settle window.
  0.2.0 added `HostContext.uci` (the
  host's staging model), `notify` and `locale` (ADR-0004).
- `@nuci/app-kit` — how first-party apps are built: Svelte 5 + `@nuci/ui`
  bundled into the app (pages stay islands), fields bound to `host.uci`
  through `HostUciStore`, `@nuci/i18n` aliased to the host's translator,
  toasts forwarded to the host, utilities-only CSS limited to the app's root
  (component styles and themes come from the host, ADR-0018), Vite config.
  Apps live in `apps/nuci-app-<id>/` and are packaged by `feed/nuci-app.mk`.

### 3.3 Cross-cutting

- **Auth:** `session.login {username, password, timeout}` → store
  `ubus_rpc_session` in `sessionStorage`. The null session
  `00000000000000000000000000000000` is used only for `session.login` and
  `system.board` pre-login. Logout = `session.destroy`.
- **Safety on network changes:** every apply of `network`/`wireless`/`firewall`/
  `dhcp` goes through the rollback protocol; the UI shows a countdown and, if
  the LAN IP changed, probes the new address (static image, since `/ubus` is
  same-origin only) and hands the session over to it for the confirm
  (ADR-0002). The probe is `/nuci/probe` (`server/probe.uc`), which checks
  that the address the connection arrived on is still assigned — a reused
  keep-alive connection survives an address change, so reachability alone
  is not evidence.
- **Realtime:** `@nuci/rpc` exposes `events.subscribe(stream, handler)`, backed
  by one `EventSource` per tab to `/nuci/events`. If the connection fails or the
  handler is not installed, the same API transparently switches to ubus polling
  (visible-tab-only, default 2s, single scheduler so requests never overlap).
  Pages never know which transport is active.
- **Theme:** stock DaisyUI `light`/`dark` via `data-theme`, system preference by
  default, user choice persisted in `localStorage`.
- **Languages (0.2):** English source catalogs (`packages/i18n/en.json`, each
  app's `src/en.json`); shipped translations in `packages/i18n/locales/` (lazy
  chunks) and `apps/*/src/locales/` (bundled into the app). The language is
  the stored choice (`nuci.locale`) or the browser's (primary-subtag match);
  switching reloads the page. Numbers, sizes, dates and durations use `Intl`
  with the active locale. `tools/check-i18n.mjs` (lint) fails on unknown
  keys and on incomplete shipped translations (missing, empty, or different
  `{placeholders}`).
- **Error handling:** every ubus status code maps to a user-visible message;
  permission denied on a page = page renders read-only with an explanation.
- **Accessibility:** DaisyUI components used with proper labels; keyboard
  navigable tables/forms; `aria-live` for apply status.
- **Bundle budget:** ≤ 120 KB gzipped for shell + login + Status overview;
  each page chunk ≤ 20 KB gzipped (tightened from 250/80 KB in ADR-0003);
  each first-party app entry ≤ 60 KB gzipped including its own Svelte
  runtime, each part it loads later with `import()` ≤ 20 KB (ADR-0004). CI
  fails over budget.
- **Request size:** uhttpd-mod-ubus rejects `/ubus` bodies over 64 KiB
  (`UH_UBUS_MAX_POST_SIZE`), and rpcd's `file.read` refuses files ≥ 256 KiB.
  `@nuci/rpc` splits batches below the limit. Backups, restores and firmware
  go through `/nuci/transfer` (ADR-0005: named files only, session in the
  `X-Nuci-Session` header, `nuci-transfer` ACL scope; uploads in chunks
  at an offset and downloads in ranges, so no request outlives
  `script_timeout`); small files still use `file.read`/`file.write` (no
  cgi-io).
- **No runtime network access other than `/ubus`** (no CDNs, no fonts fetched).

---

## 4. Repository layout

```
nuci/
├── AGENTS.md                      this file
├── README.md
├── LICENSE
├── package.json                   pnpm workspace root
├── pnpm-workspace.yaml
├── apps/
│   ├── web/                       SPA → builds to dist/ → /www/nuci/
│   └── nuci-app-<id>/             first-party apps → /www/nuci/apps/<id>/
│       ├── src/
│       │   ├── main.ts
│       │   ├── App.svelte
│       │   ├── router/            hash router + route table
│       │   ├── shell/             sidebar, topbar, login
│       │   └── pages/{status,system,network,firewall}/
│       ├── index.html
│       └── vite.config.ts
├── packages/
│   ├── rpc/                       @nuci/rpc
│   ├── uci/                       @nuci/uci
│   ├── ui/                        @nuci/ui
│   ├── i18n/                      @nuci/i18n
│   ├── app-sdk/                   @nuci/app-sdk
│   └── app-kit/                   @nuci/app-kit
├── rpcd/
│   ├── ucode/                     nuci-*.uc  → /usr/share/rpcd/ucode/
│   ├── acl.d/                     nuci-*.json → /usr/share/rpcd/acl.d/
│   └── lib/                       shared ucode collectors (used by plugins and events.uc)
├── server/
│   └── events.uc                  SSE handler → /usr/share/nuci/events.uc (uhttpd-mod-ucode)
├── feed/                          OpenWrt package feed (add as `src-link nuci`)
│   ├── nuci/                      meta package: depends on everything below
│   ├── nuci-base/                 /www/nuci + uhttpd config + SSE handler + root redirect + ACLs
│   ├── rpcd-mod-nuci/             ucode plugins
│   ├── nuci-app.mk                shared rules for app packages
│   └── nuci-app-<id>/             one Makefile per first-party app
├── e2e/                           Playwright project
│   ├── playwright.config.ts
│   ├── fixtures/                  router state fixtures (uci snapshots)
│   └── tests/
├── tools/
│   ├── qemu/                      lab scripts (see §7)
│   ├── sdk/                       OpenWrt SDK build wrapper
│   └── sync.sh                    scp dist + ucode to a running router
├── docs/
│   ├── adr/                       architecture decision records
│   ├── ubus-contracts/            recorded request/response fixtures per object
│   └── app-sdk.md                 nuci-app-* authoring guide
└── .github/workflows/             ci.yml (lint, unit, build, size), e2e.yml (QEMU)
```

Package naming follows OpenWrt conventions so `feed/` works unchanged with the
buildroot, the SDK and the Image Builder. `PKG_RELEASE` must be a plain integer
(apk version rules).

---

## 5. Conventions

- **TypeScript** `strict: true`, no `any` without a comment. Public package APIs
  have explicit types; `@nuci/rpc` wrappers are generated from
  `docs/ubus-contracts/*.json` where practical.
- **Svelte 5 runes only** (`$state`, `$derived`, `$effect`, `$props`). No legacy
  stores in new code.
- **Tailwind v4**: `@import "tailwindcss"; @plugin "daisyui";` in `app.css`, via
  `@tailwindcss/vite`. Prefer DaisyUI component classes over custom CSS; custom
  CSS lives in `packages/ui` only.
- **Icons:** `import { Wifi } from '@lucide/svelte'`. Never inline SVG icons.
  Size them with `size={14|16|18|28}`, not with classes.
- **UI drift (ADR-0018):** `pnpm lint` rejects raw controls, component classes,
  fixed colours, inline styles, field grids without `<Fields>` and direct
  network access in pages and apps (`tools/eslint/nuci-ui.js`). Missing
  something? Extend the component in `packages/ui`. A real exception is an
  inline disable with a reason.
- **Versions:** an app's feed Makefile, `manifest.json` and `package.json` carry
  the same version, and live files name only the release in
  `tools/openwrt-version` (`tools/check-versions.mjs`, part of `pnpm lint`).
- **Formatting/lint:** Prettier + ESLint (`eslint-plugin-svelte`), `svelte-check`
  must pass. ucode files are checked with `ucode -c` (syntax) in CI.
- **ucode:** host checks/tests use the router's ucode revision
  (`tools/install-ucode.sh`). 25.12's ucode rejects `export function f() {}`
  without a trailing `;` — declare functions normally and end modules with an
  `export { … };` list. Shared libs live in `rpcd/lib/nuci/*.uc` →
  `/usr/share/ucode/nuci/` and are imported as `nuci.<name>`. Every regex
  literal carries the `s` flag (`tools/ucode-regex.mjs`, run by
  `tools/check-ucode.sh`): without it ucode matches line by line, so `^...$`
  accepts text after a newline. Older ucode had the flag the other way round,
  hence the libucode floor in `feed/rpcd-mod-nuci`.
- **Commits:** Conventional Commits (`feat(network): ...`, `fix(rpc): ...`,
  `feed: ...`). One logical change per PR.
- **i18n:** never hard-code user-visible strings in pages; add keys to
  `packages/i18n/en.json`.
- **Docs:** any new `nuci.*` method gets a fixture in `docs/ubus-contracts/` and
  an ACL entry. Any decision that contradicts §2 gets an ADR.
- **License headers:** every `.ts`, `.svelte`, `.uc` and Makefile starts with
  `SPDX-License-Identifier: Apache-2.0`; `LICENSE` at the root is the full text.
- **Security:** validate everything server-side in ucode even if the UI already
  did. `file.exec` is allowed only for a fixed allowlist of binaries in the ACL.

---

## 6. Development workflow

Prerequisites on the Linux box: Node 22, pnpm 9+, `qemu-system-x86`, `qemu-img`,
`ucode` (for running plugin tests on the host), `rsync`/`scp`, `zstd`.

```sh
pnpm install
pnpm dev            # Vite dev server on :5173, proxies /ubus → $NUCI_ROUTER (default http://127.0.0.1:8080)
pnpm test           # vitest (unit + component) + ucode tests
pnpm build          # apps/web/dist
pnpm size           # bundle budget check
pnpm e2e            # boots QEMU lab if not running, runs Playwright
tools/sync.sh       # scp dist/ → /www/nuci, rpcd/ → /usr/share/rpcd, restarts rpcd
tools/sdk/build.sh  # builds .apk packages from feed/ with the 25.12 SDK
tools/imagebuilder/build.sh   # lab image with NuCI preinstalled (Image Builder)
NUCI_FEED_KEY=key.pem tools/release.sh   # dist/release: .apk + signed packages.adb + public key
pnpm i18n:template de         # start/refresh a translation catalog
```

Inner loop: keep a QEMU router running (§7), `pnpm dev` for the frontend, and
`tools/sync.sh --rpcd` whenever a ucode plugin changes (`/etc/init.d/rpcd restart`
on the router; no reboot needed).

---

## 7. QEMU lab (e2e targets)

Scripts live in `tools/qemu/`. All of them are idempotent and non-interactive.

- `fetch.sh [version]` — downloads
  `openwrt-<version>-x86-64-generic-squashfs-combined.img.gz` (default from `tools/openwrt-version`)
  from `downloads.openwrt.org`, verifies `sha256sums`, decompresses to
  `tools/qemu/images/base-<version>.img`.
- `start.sh [--version V] [--name N] [--fresh]` — boots a disposable qcow2
  overlay on top of the base image so every run starts pristine:

  ```sh
  qemu-img create -f qcow2 -F raw -b images/base-<version>.img run/N.qcow2
  qemu-system-x86_64 -M q35 -m 512 -display none \
    -drive file=run/N.qcow2,format=qcow2,if=virtio \
    -nic user,model=virtio-net-pci,net=192.168.1.0/24,host=192.168.1.2,dhcpstart=192.168.1.100,hostfwd=tcp:127.0.0.1:8080-192.168.1.1:80,hostfwd=tcp:127.0.0.1:2222-192.168.1.1:22 \
    -nic user,model=virtio-net-pci \
    -monitor unix:run/N.mon,server,nowait \
    -chardev file,id=serial0,path=run/N.serial.log,append=on -serial chardev:serial0 \
    -no-reboot   # run detached in a loop that boots again after a guest reboot
  ```

  NIC 1 = `eth0` = OpenWrt `lan` (static 192.168.1.1) with host port forwards;
  NIC 2 = `eth1` = `wan` (DHCP from QEMU user-net) so the guest has internet for
  `apk`. The serial console is logged to a file for debugging.
  QEMU runs with `-no-reboot` under a small supervisor loop: a guest reboot
  exits QEMU and the VM boots again cold on the same overlay (under TCG a
  warm reset stalls the next boot in the EFI stub for minutes, growing with
  uptime). `NUCI_QEMU_ACCEL=tcg` forces emulation on a KVM host, to
  reproduce CI.
- `provision.sh` — waits for SSH on :2222, sets the root password used by tests,
  runs `apk update && apk add uhttpd-mod-ubus uhttpd-mod-ucode rpcd
  rpcd-mod-ucode rpcd-mod-file rpcd-mod-iwinfo rpcd-mod-rpcsys`, pushes the
  locally built core packages (`nuci`, `nuci-base`, `rpcd-mod-nuci`), and
  restarts `uhttpd` and `rpcd`. Use `--packages DIR` to install every APK
  in a selected directory for an app lab.
  The 25.12 release image ships LuCI; provisioning removes it before
  installing NuCI. `--wireless` adds two `mac80211_hwsim` radios with
  `wpad-basic-mbedtls` and `iw`, sets band 2g / channel 6 / country `US`
  (hostapd rejects the default `00`) and reboots (wpad and netifd's ucode
  wireless only come up in the right order after a boot).
  Verify on the target that each listed package exists under that name in 25.12;
  adjust in one place (`tools/qemu/packages.txt`).
- `snapshot.sh save|restore <name>` — `savevm`/`loadvm` through the monitor
  socket for fast reset between test suites.
- `stop.sh` — graceful `system quit` via the monitor.
- `test-stock-install.sh` — install only the three core APKs on a fresh guest
  before provisioning. Check the SPA, probe and anonymous board call without
  manual service restarts. Images before 25.12.7 have an August uhttpd that
  cannot load the November ucode module from the feeds. Keep the minimum
  versions in `feed/nuci-base/Makefile`, `feed/rpcd-mod-nuci/Makefile` and
  `tools/qemu/packages.txt` in sync. The core
  ACL is installed after rpcd starts and needs a synchronized reload.

**CI image (Phase 6):** `tools/imagebuilder/build.sh` runs the 25.12 Image
Builder with our feed's `.apk` files dropped into its `packages/` dir:
`make image PROFILE=generic PACKAGES="nuci kmod-mac80211-hwsim wpad-basic-mbedtls iw -luci…" FILES=tools/qemu/files/`
→ `tools/qemu/images/nuci-<version>.img`, booted with
`start.sh --image …`. `provision.sh` then only sets credentials and
radios, so e2e doesn't depend on network package installs. No secrets go
into the image (rule 10).
The standard image uses `tools/imagebuilder/apps.txt` for both package selection
and the app specs run with `NUCI_E2E_IMAGE=1`. Dedicated app labs can run the
other specs. The ARM64 feed still lacked `antiblock` with 25.12.7.

**armsr/armv8** (Phase 6): `NUCI_TARGET=armsr/armv8` switches `fetch.sh`/
`start.sh` to `qemu-system-aarch64 -M virt` with the
`armsr-armv8-generic-squashfs-combined-efi` image and `QEMU_EFI.fd`
(`qemu-efi-aarch64`); `-cpu cortex-a57` under TCG, `-accel kvm -cpu host` on
aarch64 hosts. Run a second lab next to the x86 one with
`NUCI_LAB_NAME=arm NUCI_HTTP_PORT=8081 NUCI_SSH_PORT=2223`. Since 0.3 the
e2e suite is verified on armsr/armv8 only (maintainer decision, 2026-10-12):
`e2e.yml` builds the packages and the armsr Image Builder image on an x86
runner (the SDK and Image Builder ship x86_64 host tools only) and runs the
suite on `ubuntu-24.04-arm`. The x86/64 lab stays supported for local use.

**Release feed (Phase 6):** packages are architecture independent
(`PKGARCH:=all`), so one feed serves every target. `tools/release.sh` writes
the `.apk` files, an apk v3 index signed with the SDK's `apk mkndx --sign`
and the public key; `release.yml` publishes them on `v*` tags using the
`NUCI_FEED_KEY` repository secret.

---

## 8. Testing strategy

| Layer | Tool | hat |
|-------|------|------|
| ucode plugins | host `ucode` + small harness in `rpcd/test/` that stubs `ubus`/`fs` | arg validation, parsing of `/proc` fixtures, apk output parsing |
| `@nuci/rpc` | Vitest + mocked `fetch` against `docs/ubus-contracts/` fixtures | batching, session expiry, error mapping |
| `@nuci/uci` | Vitest | staging semantics, diff generation, apply/confirm/rollback state machine |
| `@nuci/ui` | Vitest + `@testing-library/svelte` | field ↔ uci binding, validation display |
| Pages | Playwright against QEMU | login, each v1 page renders real data, a save/apply round-trip per config group, rollback when LAN IP change is not confirmed |
| Perf | `pnpm size` + `e2e/tests/perf.spec.ts` (`e2e.yml` on armsr, `NUCI_E2E_PERF=1`) | bundle budgets; login interactive ≤ 4 s and overview ≤ 6 s after login under Lighthouse's mobile throttling (4× CPU, 1.6 Mbit/s, 150 ms RTT) applied through CDP, so no second browser driver is needed |

Contract fixtures in `docs/ubus-contracts/` are recorded from a real 25.12 router
with `tools/record-ubus.sh` and are the source of truth for mocks. Refresh them
when upgrading the target release.

---

## 9. Action plan

Each phase ends with a demo on the QEMU lab and a green CI run. Don't start the
next phase's pages before the previous phase's exit criteria are met.

### Phase 0 — Bootstrap (week 1)
- Monorepo scaffold, pnpm workspaces, TS/ESLint/Prettier/svelte-check, Vitest.
- `apps/web` hello-world with Tailwind v4 + DaisyUI v5 + Lucide, dark/light theme.
- `tools/qemu/*` working end to end on x86/64 25.12; `provision.sh` installs
  rpcd deps and confirms `curl -d … /ubus` works with the null session.
- `feed/` with `nuci-base` (static files + uhttpd snippet + `/` redirect with
  the `nuci.main.root_redirect` uci option) and `rpcd-mod-nuci` (empty plugin +
  ACL) building via the SDK.
- SSE spike: a minimal `events.uc` under `uhttpd-mod-ucode` that streams a
  heartbeat for 10 minutes to a `curl -N` client without being cut by uhttpd
  timeouts and exits on disconnect. Result recorded as ADR-0001 (SSE viable, or
  polling-only with reasons).
- GitHub Actions: `ci.yml` (lint, svelte-check, unit, build, size) on every
  push/PR; `e2e.yml` boots QEMU (TCG) and checks that `/nuci/` serves
  `index.html`, `/ubus` answers, and `/nuci/events` streams.
- **Exit:** `pnpm e2e` logs in through the real `/ubus` on QEMU and receives at
  least one SSE event.

### Phase 1 — Core platform (weeks 2–4)
- `@nuci/rpc`: client, batching, session lifecycle, typed wrappers for `session`,
  `uci`, `system`, `file`, `rc`, `network.*`, `iwinfo`, `log`; `events.subscribe`
  with SSE → polling fallback.
- `@nuci/uci`: config mirror, staging, change review, commit/apply/confirm/
  rollback with countdown, "unsaved changes" indicator.
- `@nuci/ui`: shell components, form fields with uci binding, `<DataTable>`,
  `<ApplyBar>`, toasts, modals.
- `apps/web`: hash router, lazy chunks, login, ACL-aware sidebar, Status →
  Overview as the first real page (uses `system.board`, `system.info`,
  `network.interface dump`, `network.wireless status`, `nuci.dhcp leases`).
- `@nuci/app-sdk`: manifest schema + `registerPage()`; `nuci.apps list`; a
  throwaway `nuci-app-hello` used only in tests to prove the extension path.
- `nuci.status`, `nuci.dhcp`, `nuci.system` ucode objects with tests.
- **Exit:** Overview page shows live data from QEMU; a uci change to
  `system.@system[0].hostname` round-trips with apply + confirm; a deliberate
  LAN IP change without confirm rolls back.

### Phase 2 — Status (week 5)
- System log, Kernel log (live follow over the `syslog`/`kernlog` SSE streams),
  Processes (kill via `nuci.status`), Realtime graphs (load, traffic per
  interface, wireless signal/rate, connections) fed by the `stats` stream and
  drawn with lightweight SVG in `@nuci/ui/charts`.
- **Exit:** all Status pages pass Playwright on both transports (e2e runs the
  suite once with SSE and once with the handler disabled to exercise polling);
  streams pause in hidden tabs.

### Phase 3 — System (weeks 6–7)
- General (hostname, timezone via `nuci.system timezones`, NTP), Administration
  (password via `rpc-sys password_set` or `nuci.system`, dropbear, uhttpd certs),
  Software (`nuci.pkg` over apk, with background job status), Startup (`rc`
  list/init + `/etc/rc.local` editor), Backup (download/restore via
  `file.read`/`file.write` + `sysupgrade -b`), Flash firmware
  (`system.validate_firmware_image` → `system.sysupgrade`), Reboot.
- **Exit:** package install/remove and firmware validate flows pass e2e;
  sysupgrade itself is tested manually only.

### Phase 4 — Network (weeks 8–11, the largest phase)
- Interfaces (list/status, edit protocol-specific forms for static/dhcp/dhcpv6/
  pppoe/none, firewall zone assignment, DHCP server tab, advanced), Devices
  (bridges, VLANs, 802.1q), Wireless (radios, SSIDs, security, scan + join,
  associated stations), DHCP & DNS (dnsmasq general/advanced, static leases,
  active leases), Hostnames, Static routes (v4/v6), Diagnostics.
- Protocol forms are table-driven (`proto-registry.ts`) so new protos are data,
  not new pages.
- **Exit:** full Network group e2e; apply of an interface change goes through
  rollback protocol; wireless scan works on QEMU with `mac80211_hwsim`
  (`apk add kmod-mac80211-hwsim` in provision for this suite).

### Phase 5 — Firewall (weeks 12–13)
- General (fw4 defaults), Zones (with forwardings), Port forwards, Traffic
  rules, NAT rules. All via uci `firewall`; `fw4 print`/`reload` exposed through
  `nuci.firewall` for a "preview ruleset" view.
- **Exit:** Firewall e2e; a port-forward added in the UI is visible in `nft list`.

### Phase 6 — Hardening and 0.1 release (weeks 14–15)
- Image Builder-based CI image, armsr/armv8 nightly, bundle budget tightening,
  accessibility pass, i18n catalog extraction, `docs/app-sdk.md`, release
  packaging and a signed feed published from GitHub Releases.
- **Exit:** tagged `v0.1.0`, feed installable with `apk add nuci` on a stock
  25.12 x86/64 and one real device.
- **Status:** tagged 2026-10-12. Validated on QEMU x86/64 and armsr/armv8
  (signed-feed install on stock images); the real-device install is still
  open and is carried into Phase 12.

### Phase 7 — App platform 0.2
- ADR-0004: apps stay islands (own UI runtime), but configuration goes
  through the host. `HostContext.uci` exposes the host's staging model
  framework-neutrally (`load`, `isLoaded`, `get`, `getBase`, `sections`,
  `getSection`, `resolve`, `set`, `add`, `remove`, `order`, `canWrite`,
  `busy`, `subscribe`); the host's ApplyBar applies app changes with the
  rollback protocol. `@nuci/app-sdk` 0.2.0 is a minor, additive release.
- `@nuci/uci`: a reactive adapter over `HostContext.uci` for apps that bundle
  Svelte; `@nuci/ui`'s context depends on a `UciView` interface, not on
  `UciStore`, so the same field components work in core and in apps.
- App build tooling: shared Vite library config (single ES module + CSS,
  DaisyUI without themes so the host's theme applies), an OpenWrt Makefile
  template, workspace layout `apps/nuci-app-<id>/` (UI, manifest, optional
  rpcd plugin and ACL) packaged as `feed/nuci-app-<id>/`.
- Port the hello fixture to Svelte + `@nuci/ui` with a uci-bound field.
- **Exit:** the hello app edits a uci option through `@nuci/ui` fields, the
  change shows in the host's change review and applies with rollback on QEMU;
  `docs/app-sdk.md` describes the 0.2 API.

### Phase 8 — Lifting 0.1 limitations
- Streaming transfer handler (`/nuci/transfer`, `uhttpd-mod-ucode`,
  session-authenticated like `/nuci/events`): backup download of any size,
  restore and firmware upload without 45 KiB `/ubus` chunks. Verified and
  recorded in ADR-0005.
- Interface protocols `6in4`, `6rd`, `dslite` in `proto-registry.ts`, offered
  only when installed (stock `network get_proto_handlers`; no new method).
- Devices: bridge VLAN filtering editor (`bridge-vlan` sections, port
  tagging/PVID) with the rollback protocol.
- **Exit:** e2e: a backup larger than 256 KiB downloads and restores; firmware
  upload uses the stream; a `6in4` interface is created and accepted by
  netifd; a VLAN-filtered test bridge applies (and an unconfirmed change on
  `br-lan` rolls back).

### Phase 9 — Users and ACLs
- ADR-0006 amends D17: non-root users are supported. rpcd `login` sections
  with ACL groups; roles are presets of `nuci-*` groups (administrator,
  operator, read-only) plus custom selection. Passwords are hashed on the
  router by a narrow `nuci.users` method (never stored in clear, never sent
  back); root cannot be removed or demoted.
- System → Users page; every page handles read-only and hidden states for
  limited sessions; app ACL groups are offered for assignment.
- **Exit:** e2e: create a read-only user, log in as it, see only permitted
  pages with no write controls, and get permission errors server-side when
  calling write methods directly; delete the user.

### Phase 10 — First apps
- `nuci-app-wireguard` (proto `wireguard` interfaces, peers, key generation
  on the router, peer config + QR export), `nuci-app-ddns` (`ddns-scripts`),
  `nuci-app-upnp` (`miniupnpd`, active redirects), `nuci-app-sqm`
  (`sqm-scripts`). Each ships manifest, UI, ACL group, any `nuci.*` methods
  with the usual tests/fixtures, and depends on the backing OpenWrt package.
- **Exit:** e2e per app on QEMU: WireGuard tunnel between the lab router and a
  peer comes up (handshake visible); DDNS service config round-trips and its
  status is shown; a UPnP redirect requested by a client appears in the list;
  SQM on wan creates the cake qdisc (`tc qdisc`).

### Phase 11 — Translations
- Complete `zh-CN` and `de` catalogs for core and the four apps; language
  switcher (persisted like the theme); `Intl`-based formatting of numbers,
  bytes, dates and durations; `lang` attribute; CI fails on missing keys
  for shipped locales.
- **Exit:** e2e runs the shell, Status overview and one page per group in
  each language without missing-key fallbacks; size budget holds (catalogs
  are lazy chunks).

### Phase 12 — 0.2 release
- Image Builder CI image with the apps, x86/64 and armsr/armv8 runs, perf and
  accessibility checks for new pages, release notes, signed feed.
- **Exit:** tagged `v0.2.0` (pushed only with the maintainer's go-ahead),
  feed installs `nuci` and each app on stock 25.12 images; the real-device
  install from Phase 6 is done or explicitly waived by the maintainer.
- **Status:** tagged 2026-10-12. Final packages validated on QEMU
  armsr/armv8 (signed-feed install of `nuci` and the four apps on a stock
  image; full e2e, accessibility and perf against the Image Builder image);
  x86/64 passed the full suite during development. The real-device install
  was waived by the maintainer for 0.2.

---

### Phase 13 — CI on GitHub Actions (0.3)
- Actions enabled for the repository (they were off until 0.2.0).
  `ci.yml` unchanged (hosted x86: lint, svelte-check, unit + ucode tests,
  build, size). `e2e.yml` replaces the x86 TCG job and `nightly.yml`: packages
  and the armsr image are built on `ubuntu-24.04`, the suite (both
  transports, a11y, perf) runs on `ubuntu-24.04-arm` with KVM when the
  runner exposes `/dev/kvm`, TCG otherwise. Runs on pushes to `main`, pull
  requests and manually. `release.yml` publishes tags with the
  `NUCI_FEED_KEY` secret (set by the maintainer).
- **Exit:** `ci` and `e2e` green on `main`; the first tag pushed after the
  secret exists produces a GitHub Release with an installable feed.
- **Status:** `ci` and `e2e` green on `main` since 2026-10-13 (e2e about
  22 min per transport under TCG after the lab switched to cold restarts).
  The release step waits for the secret and moves to the 0.4 release
  (Phase 19); `v0.2.0` stays an unpushed local tag.

### Phase 14 — First-run setup wizard (0.3)
- A fresh OpenWrt router has no root password and rpcd then accepts any
  password for root, so the client cannot tell from the login. New method
  `nuci.system setup_status` → `{ root_password: bool }` (reads
  `/etc/shadow`; ACL group `nuci-admin`). After login the shell opens
  `#/setup` when root has no password; System → Setup wizard opens it any
  time.
- Steps: (1) root password (`rpc-sys password_set`, set immediately, required
  to leave the wizard except by an explicit skip); (2) internet: the `wan`
  interface as DHCP, static or PPPoE (offered when the handler is installed),
  reusing `proto-registry.ts`; (3) Wi-Fi: per radio enable, country, SSID,
  encryption (WPA2/WPA3), key; skipped without radios; (4) time zone and
  hostname; (5) review of the staged changes → one apply through `@nuci/uci`
  with the rollback protocol. Everything except the password is staged, so
  the wizard can be left at any step without side effects.
- **Exit:** e2e on a router whose root password was removed: the wizard
  opens after login, sets the password, changes wan/Wi-Fi/time zone, the
  apply confirms and the values are on the router; the wizard does not open
  again; the same flow passes in `de` and `zh-CN` without missing keys.
- **Status:** done 2026-10-12; passes in CI under TCG.

---

### Phase 15 — UX fixes from the design review (0.4)
- Overview: the wireless card lists radios whose networks are all disabled
  (today it says "No wireless devices").
- Wireless: row actions stay reachable on narrow screens.
- Port forwards (and other add dialogs): nothing is staged until the dialog
  is confirmed; cancelling leaves no change behind.
- Software: search works on a router whose package lists were never
  downloaded (the page offers or runs `nuci.pkg update` when lists are
  missing or stale).
- **Exit:** e2e covers each fix (mobile viewport for the Wireless table);
  the affected screenshots in `docs/design/screenshots/` are refreshed.
- **Status:** done 2026-10-13. Draft sections in `@nuci/uci` (`add(…,
  { draft: true })` + `confirmDraft`, `@nuci/app-sdk` 0.3.0) back every add
  dialog; `<Form>.reveal()` shows all errors on *Done*; tables stack on
  phones (`nuci-stack` in `@nuci/ui` styles); `nuci.pkg lists` reports the
  cached indexes (tmpfs, empty after every boot). e2e: `ux.spec.ts`.

### Phase 16 — Attended sysupgrade (0.4)
- ADR-0007: the router, not the browser, talks to the build service
  (`sysupgrade.openwrt.org` or the server in `attendedsysupgrade.server`)
  through the stock `owut` client; the browser still talks only to the
  router. Shipped as `nuci-app-asu` (depends on `owut`), so routers without
  it make no outside requests.
- `nuci.asu` methods (names fixed after checking `owut` on the target):
  check for a newer release or revision, request a build with the installed
  packages, download and verify the image, then hand it to the existing
  flash flow (keep settings) — all as detached jobs with status polling.
- QEMU sysupgrade test (manual-only since Phase 3): flash an Image Builder
  image on the lab with settings kept; settings and NuCI survive the
  upgrade. The ASU flow runs against a local stub of the build-service API
  so e2e does not depend on the internet.
- **Exit:** e2e: the app finds a "newer" image on the stub, builds,
  downloads, verifies and flashes it; the router comes back with its
  settings and packages.
- **Status:** done 2026-10-13 (ADR-0007 accepted). `nuci-app-asu` 0.4.0,
  `upgrade.spec.ts` in its own Playwright project after the rest of the
  suite (last transport pass only), the build-service image from
  `NUCI_IB_ASU=1 tools/imagebuilder/build.sh`. Also verified by hand with
  the public service: 25.12.0 → 25.12.5 on the armsr lab.

### Phase 17 — Apps round 2 (0.4)
- `nuci-app-nlbwmon` (`nlbwmon`): traffic per client and protocol over the
  accounting period, settings (period, networks, database); read through a
  narrow `nuci.nlbwmon` method over `nlbw` output.
- `nuci-app-adblock` (`adblock`): enable, sources/blocklists, allow/deny
  lists, status and statistics, refresh as a job.
- Same rules as Phase 10: manifest, UI, ACL group, typed `src/api.ts`,
  host tests, fixtures, `zh-CN`/`de` catalogs, size budget.
- **Exit:** e2e per app: nlbwmon shows the lab client's traffic after a
  transfer; adblock blocks a domain from a local test list (lookup through
  dnsmasq returns the block answer) and unblocks it via the allow list.
- **Status:** done 2026-10-13. `nuci-app-nlbwmon` 0.4.0 (Status → Traffic
  usage) and `nuci-app-adblock` 0.4.0 (Services → Adblock), both in the lab
  image (adblock off there: `tools/qemu/files/etc/uci-defaults/99-nuci-lab`).
  e2e: `apps2.spec.ts` without internet (nlbwmon counts the client only, so
  its traffic to the router is not local-to-local; adblock blocks a subdomain
  of a dnsmasq `address=` zone); both pages in the a11y and i18n runs.

### Phase 18 — Platform leftovers (0.4)
- After a protocol package is installed, the Interfaces page offers to
  restart the network service (narrow method, confirmation dialog, the
  page reconnects afterwards); `get_proto_handlers` then lists it.
- Transfers longer than `script_timeout`: uploads and downloads through
  `/nuci/transfer` resume by offset across several requests, so a slow link
  can move a firmware image of any size (ADR-0005 amended).
- **Exit:** e2e: install a protocol, restart from the page, create an
  interface with it; a transfer throttled past `script_timeout` completes.
- **Status:** done 2026-10-13. `nuci.network` (`protocols`, `restart`,
  ACL group `nuci-network`): the Interfaces page lists protocols installed
  since netifd started and restarts the service after a confirmation, then
  waits for netifd's new start; `ipip` joined `proto-registry.ts`. Radios
  and access points come back after the restart. ADR-0005 amended:
  chunked, resumable uploads and ranged downloads. e2e: `network.spec.ts`
  (install `ipip`, restart, create a tunnel), `system.spec.ts` (13 MB
  upload throttled to about 80 s).

### Phase 19 — 0.4 release
- Release notes, perf and accessibility checks for new pages, signed feed
  published from the tag (needs the `NUCI_FEED_KEY` secret).
- **Exit:** tagged `v0.4.0` (pushed only with the maintainer's go-ahead);
  the feed installs `nuci` and every app on a stock 25.12 armsr image.

---

### Phase 20 — DNS over HTTPS and Wake on LAN (0.5)
- `nuci-app-https-dns-proxy` (`https-dns-proxy`): resolver instances
  (provider presets or a custom RFC 8484 URL, bootstrap servers, listen
  port), which dnsmasq instances use them, forced LAN DNS, canary domains;
  status of the running instances through a narrow `nuci.https_dns_proxy`.
- `nuci-app-wol` (`etherwake`): saved targets (`etherwake` config), wake a
  target or a known host (DHCP leases, static hosts) through `nuci.wol wake`
  (MAC, interface and password validated; argv only).
- **Exit:** e2e: an instance pointed at a local DoH stub (test CA through
  `ca_certs_file`) answers a lookup through dnsmasq, and dnsmasq returns to
  its own servers when the proxy is disabled; a magic packet for a target's
  MAC leaves the chosen interface (counted by an nftables `netdev` egress
  rule).
- **Status:** done 2026-10-14 (`apps3.spec.ts`; the DoH stub is
  `e2e/lib/doh-stub.ts` with a CA made by openssl per run).

### Phase 21 — frp client and miniDLNA (0.5)
- `nuci-app-frpc` (`frpc`): server connection (address, port, token),
  proxies (tcp, udp, http, https, stcp, xtcp) as `conf` sections, the local
  admin API for status; `nuci.frpc status` reads the proxies' state from it.
- `nuci-app-minidlna` (`minidlna`): enable, interface, port, name, media
  folders (typed: audio, video, pictures), rescan as a job; `nuci.minidlna
  status` reads the file counts from minidlna's status page.
- **Exit:** e2e: frpc connects to an `frps` on the lab itself, a tcp proxy
  is shown as running and its remote port reaches the local service;
  miniDLNA indexes a folder with a test picture and the page counts it.
- **Status:** done 2026-10-14 (`apps3.spec.ts`; `frps` is in the lab image
  for the test only, disabled like https-dns-proxy and frpc by
  `99-nuci-lab`).

### Phase 22 — uHTTPd (0.5)
- `nuci-app-uhttpd` (`uhttpd`): listeners (HTTP, HTTPS, redirect to HTTPS),
  limits and timeouts, RFC 1918 filter, certificate details and
  regeneration (job) from the `cert` defaults. NuCI's own handler entries
  (`ubus_prefix`, `ucode_prefix`) are not editable here and
  `max_requests` stays at least 6 (§3.1). Changes apply with the rollback
  protocol, so a listener change that cuts off the browser rolls back.
- **Exit:** e2e: a keep-alive and a listener change apply and confirm; an
  unconfirmed change that drops the browser's listener rolls back; a new
  certificate replaces the old one (validity and serial shown).
- **Status:** done 2026-10-14 (System → Web server; depends on
  `px5g-mbedtls`, so the lab now serves HTTPS too; `/nuci/probe` checks the
  committed listeners, ADR-0002 amended).

### Phase 23 — 0.5 release
- Release notes, perf and accessibility checks for the new pages, signed
  feed from the tag.
- **Exit:** tagged `v0.5.0` (pushed with the maintainer's go-ahead); the
  feed installs `nuci` and every app on a stock 25.12 armsr image.
- **Status:** notes in `docs/releases/v0.5.0.md`; 0.4.0 was never published
  (Actions billing), so 0.5.0 is the next release and carries 0.4. The feed
  key is derived from the `NUCI_FEED_KEY` passphrase secret
  (`tools/derive-feed-key.sh`). Validated 2026-10-15: on a stock 25.12.0
  armsr/armv8 image `apk add nuci` and all twelve apps install from the
  published, signed feed without `--allow-untrusted`; the interface is
  served and 22 `nuci.*` ubus objects appear. This also closes the Phase 19
  install check.

### Phase 24 — Sequential application coverage
- Inventory: `docs/app-ports.json`, a dated snapshot of official OpenWrt LuCI
  applications. Core equivalents are recorded separately; applications outside
  that upstream tree may be added explicitly. No directory is proof of full parity.
- First port: `nuci-app-frps` (Services → frp server), backed by `frps`.
  Edit the 25.12 INI-backed `frps.common` options through host staging; narrow
  `nuci.frps status` and `service` (detached job), translated UI and feed package.
- frps verified 2026-11-10: real frpc forwarding HTTP, service/boot controls,
  read-only rpcd user, German/Chinese, light/dark accessibility; contract in
  `docs/ubus-contracts/nuci.frps.json`. SDK APK installation and the four
  browser tests against the installed artifact also pass.
- adblock-fast verified 2026-11-10: local list download, DNS block/allow round
  trip, read-only user and translated accessibility checks. Its Reload lists
  action uses `dl`: 1.2.4 `reload` can retain the successful old output.
  SDK APK installation and the four browser tests against it also pass.
- adguardhome verified 2026-11-10: service settings stage only on Done, cancelled
  edits disappear, apply/service round trip, read-only user and translated dialog
  accessibility. The installed init passes bare `GOMEMLIMIT`, so `memlimit` is
  labelled in bytes (the upstream config comment calls it MB). DNS filters and
  clients remain in the backend YAML configuration.
  SDK APK installation and all four browser tests against it also pass.
- advanced-reboot verified 2026-11-10: 44 enabled stable device profiles;
  independently implemented environment, selector-byte and mirrored bootconfig
  protocols, confirmed controls and bounded image inspection. Eight host tests
  exercise every profile in both directions; five QEMU browser tests cover
  unsupported hardware, acknowledgements, cancellation, translations and ACLs.
  Real target environment-tool and SquashFS-reader checks use private fixtures.
  Physical dual-bank hardware remains untested.
  SDK APK installation (helper, registry and tools) and all five browser tests
  against the installed package also pass.
- AList is retired in the target feed; OpenList provides and migrates it.
  `nuci-app-alist` is a compatibility package for `nuci-app-openlist`,
  preserving the upstream replacement rather than depending on a missing backend.
- OpenList verified 2026-11-10: staged service/listener/TLS/database/log settings,
  bounded logs and controls; four browser tests pass against installed APKs on
  the enlarged ARM lab, including a real API response and generated settings.
  Empty listener options retain the backend defaults. The AList compatibility
  APK also installs. Database providers and files stay in OpenList's web UI;
  non-SQLite databases, TLS listeners and legacy migration remain untested.
- AntiBlock integration: its stock 2.1.2 init passes CIDR notation from
  `network.lan.ipaddr` to a program requiring a plain IPv4 address. The app
  supplies a thin `nuci-antiblock` procd adapter sourcing the installed backend
  init, with a ucode helper normalizing that one address query. Its controller
  replaces the stock controller while installed; the previous stock boot flag
  is recorded and restored on removal. Backend executable code is unchanged.
- AntiBlock verified 2026-11-10: eight host and two frontend validation tests;
  four browser tests pass against its installed APK, including actual DNS-induced
  host routing on an isolated veth, excluded subnets, statistics, stop cleanup,
  translated accessibility and read-only permissions. Package removal restores
  both former stock boot states and preserves domain files. The development sync
  path runs app setup hooks before enabling controllers, matching installation.
- Apinger verified 2026-11-10: independently staged interface, target and all
  three alarm editors; live reports and bounded RRD history through own RPC,
  without the native CGI graph generator. Seven host tests and two frontend
  validation tests pass. Four browser tests pass against the installed SDK APK:
  real down alarm and ICMP recovery after an applied address change, RRD updates
  and both chart components, translated accessibility and read-only permissions.
  Native RRD buckets are five minutes; fresh history can contain missing samples.
- Aria2 integration: the stock 25.12 init omits `enable-dht=false` instead of
  writing it, while aria2 defaults IPv4 DHT to true. On explicit settings Done,
  NuCI normalizes the two DHT controls and stages corresponding disabled flags
  in the backend-supported `extra_settings` list. The effective value of legacy
  extra DHT flags is preserved when opening the editor. This uses the existing
  staging/apply protocol and changes no backend executable or init script.
  Its native init recursively resets file modes in each config directory; two
  instances sharing a directory leave the first credential file mode 0644.
  NuCI requires non-overlapping config directories for enabled instances.
- Aria2 verified 2026-11-10: 72 native settings, twelve backend tests and three
  frontend tests. Its installed SDK APK passes four browser tests, including
  generated credentials, actual DHT settings, an authenticated byte-accurate
  download, redacted reports, two concurrent instances with private credential
  files, translated accessibility and read-only permissions. The SDK wrapper
  retains forced feed reindexing for newly added packages and checks selected
  package links before building. TLS, proxy and live BitTorrent remain untested.
- Babeld verified 2026-11-10: 55 staged global, interface/default and ordered
  filter fields, native neighbor/route status and bounded logs. Seven host and
  two frontend tests pass; four installed-APK browser tests cover an actual
  veth/namespace neighbor, a kernel route in isolated table 241, filter-order
  withdrawal/recovery, translations, accessibility and read-only permissions.
  Enabling removes `ignore`: the native init emits an invalid daemon option for
  false values. Table IDs are limited to 1–255: native Linux netlink silently
  truncated 16113 to 241. Babeld joins ADR-0002's 10 s settle set; the package
  requires `nuci-base >= 0.5.0-r2` through the app template's optional versioned
  extra dependencies. The old-core install is rejected; both new APKs install
  with source-matching files. All three apply/rollback browser regressions pass.
  Authentication keys, wireless/tunnel tuning and source-specific IPv6 remain
  untested. Full repository tests: 174 unit/component and 238 ucode pass.
- BCP38 verified 2026-11-10: all six native settings use local drafts, with
  IPv4 canonicalization and redundant overlap removal. Five host and two
  frontend tests pass. Four final installed-APK browser tests verify real
  incoming/outgoing filtering, manual and detected subnet exceptions, counters,
  staged apply, translated accessibility and read-only permissions. Packet
  baselines use distinct source addresses from filtered probes: the native
  backend filters new connections only. Its first section is the only one
  processed, and nftables cannot merge narrower manual exemptions with a
  containing detected subnet; both constraints are explained in the UI.
- ADR-0009: SDK 0.5.0 optional manifest `connectivityConfigs` lets apps select
  the host's existing 10 s apply settle window for their own UCI configs.
  Both parsers validate bounded declarations. The host records them before
  importing an authorized app and snapshots them for apply. BCP38's installed
  manifest and apply timing pass the browser test; old core/rpcd versions are
  rejected by its package constraints. Core/rpcd APK files match source.
  All three core rollback browser regressions pass; full repository tests:
  178 unit/component and 244 ucode tests pass. DHCP exemption packets, routed
  forwarding and physical BCP38 hardware remain untested.
- BMX7 verified 2026-11-10: 30 staged native settings, public JSON status and
  detached controls. Six backend and two frontend tests pass. All four installed
  APK browser tests cover authenticated peering, IPv6 HNA routing in private
  table 171, real packets, dynamic hostname reload with stable identity, peer
  announcement addition/withdrawal, translations, accessibility and read-only
  permissions. Native rate configuration accepts only numeric bit/s (72 through
  257698037760), despite suffixes in formatted status. Originators are individual
  public-ID JSON files. The test peer runs as a detached job because its daemon
  can retain file.exec output pipes past the RPC timeout. Entry is 34.2 KiB gzip;
  full tests pass: 180 unit/component and 250 ucode. Physical wireless meshes,
  optional tunnel/plugins and trust/identity administration remain untested.
- Chrony verified 2026-11-11: 53 staged settings across ten native section
  types, fixed local-socket CSV reports and detached controls. Six backend and
  two frontend tests pass. Four installed-APK browser tests cover native pool
  normalization, real NTP source selection and local client response, applied
  source replacement/recovery, explicit sysntpd conflict handling, translations,
  accessibility and read-only permissions. A minimal procd trigger restarts
  a running Chrony after apply; stopped services remain stopped. The native
  generator emits maxsources only for section name pool; it emits an invalid
  clockleapsecmode for the UCI leap-mode option, which this editor preserves but
  does not expose. Entry is 35.8 KiB gzip. NTS, symmetric peers, clock steps,
  smoothing convergence and physical hardware remain untested.
- ClamAV integration finding: stock clamd 1.4.3 forks away from procd, which
  then reports it stopped while a live scanner answers PONG and detects a
  custom signature. The app sources the native clamd/freshclam init scripts
  through thin adapters whose helpers add only the supported foreground flag;
  native configuration generation is retained. Original controller boot flags
  are recorded and restored on removal, as for AntiBlock. The native milter
  remains its own controller with foreground operation required. Adapter init
  templates are installed outside /etc/init.d; their setup hook creates the
  controllers and preserves existing start/boot state, avoiding OpenWrt
  default_postinst unconditionally starting newly packaged init scripts.
- ClamAV verified 2026-11-11: 84 staged scanner/updater/milter fields, fixed
  jobs, bounded reports and native custom-only updates. Seven backend and two
  frontend tests pass. All four installed-APK browser tests exercise real
  harmless signature detection, clean files, an update under nobody, signature
  reload changing detection, scanner PID replacement on apply, updater/milter
  startup, translations/accessibility and read-only permissions. All four
  stock boot-flag combinations survive removal with config/signatures intact
  and no unsolicited starts; running legacy daemons are adopted under procd
  with disabled boot flags retained and PONG afterward. Nine installed files
  match source; entry 35.8 KiB gzip. Test inputs need explicit readable modes
  because rpcd file.write creates 0600 files despite requested 0644. Full public
  databases, mail policies and on-access scanning remain untested.
- Runtime reload finding (ClamAV lifecycle verification): stock rpcd SIGHUP
  self-exec retains ucode source descriptors. The lab grows from 178 to 349
  descriptors after one reload and eventually cannot compile any NuCI object
  at its 1024 limit. ADR-0010 adds a startup pass marking trusted read-only
  ucode source descriptors close-on-exec, pinning wrappers until process exit.
  A one-shot callback in rpcd's existing uloop marks sources loaded later;
  the early pass also bounds rapid reloads before that callback.
  rpcd-mod-nuci r4 installs this fix with one clean restart; app hooks retain
  session-preserving reload afterward.
- ADR-0010 verified with rpcd-mod-nuci 0.5.0-r4: stock musl fdopen(re)
  marks compiler source descriptors close-on-exec without architecture-specific
  ioctl numbers. An early pass and one-shot existing-loop timer cover startup;
  wrappers stay pinned until exec. Twenty reloads plus 500 manifest calls retain
  the original session and saved UCI delta at 179 descriptors. Real APK cycles
  stay at 173–179 with objects available. The final installed core/app pass eight
  browser checks (ClamAV, reload regression and all three apply/rollback cases).
  Full tests pass: 184 unit/component, 266 ucode. ClamAV requires r4.
- Application reload ordering (ADR-0012): app install/removal hooks wait for a
  fresh rpcd registration and a completed nuci.apps call. SIGHUP returns before
  self-exec and plugin discovery finish; overlapping remove/install reloads can
  otherwise leave a newly installed object absent. rpcd-mod-nuci 0.5.0-r5 ships
  the bounded readiness helper; newly built app packages require r5. Core
  installation still performs a clean restart, then waits for readiness.

- Cloudflared verified 2026-11-11: all 15 native UCI settings, narrow process
  status and fixed detached controls. Four backend and two frontend tests pass.
  All four installed-APK browser tests pass: real daemon metrics with synthetic
  credentials and a loopback edge override, staged apply/reload, boot controls,
  translations, accessibility and read-only permissions. Native YAML validation
  passes. No public tunnel is created; authenticated edge connections require
  operator credentials and remain untested. Tokens, process arguments, logs and
  credential files are omitted from status. Entry is 31.2 KiB gzip; full tests
  pass: 186 unit/component and 270 ucode.
- Custom Commands verified 2026-11-11 (ADR-0011): independent staged
  definitions, root-owned executable allowlist, literal argv and opt-in extra
  arguments, separate inspect/manage/run ACLs and bounded detached execution.
  Four backend and two frontend tests pass. All four installed-APK browser
  checks pass: cancellation, apply, exact output/download, no shell evaluation,
  timeout (exit 137), 64 KiB output cap (exit 153), run-only permissions, anonymous
  denial, translations, accessibility and read-only restrictions. Entry is
  26.2 KiB gzip. No LuCI configuration import, shell command-line parser, binary
  output or anonymous links are provided; configured actions execute as root
  and can have lasting effects outside UCI rollback.
- CoovaChilli verified 2026-11-11: 104 native settings, selected-instance
  bounded client status, detached controls and native authorization/logout.
  Six backend and two frontend tests pass. Eight final installed-package browser
  checks pass: real DHCP, HTTP redirection, authorized HTTP delivery, logout and
  portal reload, translations, accessibility, read-only ACLs, mixed native/helper
  reloads with preserved SID/UCI delta and all three apply/rollback regressions.
  Native scalar-only init output requires comma-separated collections; correct
  keys include adminpasswd, dhcpgateway and uamuiport. New instances and edited
  stock hooks use isolated nft input/forward guest-device guards at priority -10;
  custom hooks and explicit TUN zone policy are retained. Three APK removal/
  reinstallation cycles verify managed-instance disablement, hook restoration,
  guard cleanup, unchanged boot state and RPC readiness with ADR-0012. Final
  descriptor count is 196, within the regression bound. All ten app files plus
  the new core helper match source. Entry is 35.6 KiB gzip; full tests pass:
  190 unit/component and 280 ucode. External RADIUS, IPv6/VLAN and physical
  wireless remain untested.
- CrowdSec Firewall Bouncer verified 2026-11-11: 21 staged settings, private
  JSON-quoted YAML, TLS verification on by default, functional per-hook switches
  and a generated controller retaining the native nft engine/jail. Six backend
  and two frontend tests pass. Four installed-APK browser checks plus an extra
  read-only UCI-denial check pass: real authenticated local API decisions, ICMP
  bans/removal, interface exemptions, input-hook disabling, applied reload, TLS
  rejection/explicit override, translations and accessibility. All four boot/run
  adoption/removal combinations preserve config and original boot choices and
  clean up the generated controller and tables. Native daemonize is ignored;
  no foreground wrapper is needed. The native backend strips CIDR prefixes and
  exempts established connections; both limits are stated in the UI. Entry is
  33.1 KiB gzip. Live CrowdSec, CA-signed remote APIs, IPv6/forwarded packets
  and physical WAN devices remain untested.
  Full repository verification passes: 192 unit/component and 286 ucode tests.
- Each port must pass checks, host tests, build/size and an app-specific QEMU
  round trip before the next app starts. Preserve blocked entries with evidence.

- DAWN verified 2026-11-11: 74 native settings, bounded network/client/hearing
  reports, six ucode and two frontend tests. Four final installed-APK browser
  tests pass with real loopback DAWN TCP announcements, signed signal values,
  an applied score change from 125 to 165, report expiry, service/boot controls,
  German/Chinese, accessibility and read-only ACL denial. Networking, encryption,
  logging and managed SSIDs need an explicit Restart after apply; native Reload
  updates metrics/timers/socket directory and distributes configuration to peers.
  Physical radios/client steering, mDNS, multicast/broadcast and encrypted peer
  sessions remain untested. All six immutable payload files match source; daemon
  stopped/boot disabled and configuration values restored. Entry: 37.5 KiB gzip.
  Full repository: 194 unit/component and 292 ucode tests pass.

- Dockerman integration: use the local Docker Engine HTTP API
  over its Unix socket from bounded detached jobs, keeping rpcd responsive.
  Inventory/status must exclude environment, registry/proxy credentials and
  command output; management/configuration and transfer RPCs have separate ACLs.
  The stock dockerd boot helper commits network/firewall configuration directly;
  ongoing app boot/restart integration must avoid that helper and stage optional
  bridge/firewall preparation through the host apply protocol instead. Large
  image/container archives use bounded chunk RPCs over `/ubus`, with named private
  transfer files; no browser access to the Docker socket or new HTTP endpoint.
- DCWAPD integration: the stock init commits network/wireless
  configuration outside the rollback protocol and Stop tears down even disabled
  channel sets. The app must use its own procd controller to run the unchanged
  daemon against preconfigured bridges, without invoking those stock network
  mutation functions. Any bridge preparation is staged through the host UCI
  model and applied with ADR-0002. Native boot state is adopted/restored, while
  removing the UI/controller never deletes network or wireless configuration.
- DCWAPD verified 2026-11-11: all 16 native settings, six ucode and four
  frontend tests; four final installed-APK browser checks pass with host-staged
  netifd bridge creation, real native VAP/kernel profiles, actual UDP destination
  MAC/interface remapping and filter-mismatch recovery after apply. Stop retains
  committed network configuration. German/Chinese, accessibility and real limited
  users pass, including denial of unrelated network/wireless reads. Bridge writes
  use the optional `nuci-dcwapd-network` ACL; the main ACL only reads its own config
  and status. Four native boot/run combinations pass actual final-APK adoption and
  removal without any byte change to network/wireless/DCWAPD configs or the native
  init; original boot flags are restored and controllers/filter state removed.
  Repeat with `tools/qemu/test-dcwapd-lifecycle.sh`. All eight immutable files and
  the generated controller match source. Owned test bridges/namespaces are removed;
  daemon and boot are off. Physical client negotiation/reassociation/radios remain
  untested. Entry: 30.8 KiB gzip. Full repository: 200 unit/component and 304 ucode
  tests pass. Generated filter files/records are tracked, private and root-owned;
  symlinks, writable files and unknown filter files are refused.
- NoPorts (csshnpd) verified 2026-11-11: all nine native UCI settings across
  staged instances, narrow status/service/enrollment RPC, six ucode and two
  frontend tests. Four installed-APK browser checks pass: synthetic RSA atKeys
  load in the real daemon and reach a private directory endpoint; explicit
  restart after staged changes; native enrollment failure without keys/OTP leaks;
  boot controls, German/Chinese, accessibility and read-only ACL denial. Native
  UCI metadata is ignored by option validation. Enrollment uses fixed argv,
  a private umask, 0600 keys, existing-file refusal and a three-minute bound.
  All seven payload files match source; jobs are private, native daemon is
  stopped/boot disabled and temporary key homes/sockets are cleaned up.
  Account enrollment/approval, authenticated tunnels and non-root SSH identities
  remain untested. Native init has no apply reload trigger; the page directs
  Restart after apply. Entry: 28.6 KiB gzip. Full repository: 196 unit/component
  and 298 ucode tests pass.


- Dockerman verified 2026-11-12: local Docker Engine 29.6.1/API 1.55,
  bounded detached jobs, sanitized public inventory, separately authorized
  management/configuration, chunked disk-backed archives and a bidirectional
  80×24 text TTY. Eight ucode and four frontend tests pass. Five final installed
  APK browser tests pass: real containers and console cleanup, limits/lifecycle,
  persistent volumes, network attach/detach, archive and image build/load/save,
  staged daemon apply/restore, private authenticated registry push/pull, German/
  Chinese accessibility and read-only ACL denial. BusyBox ps requires `w` on
  this target, now the configurable default. Apply restarts a running daemon;
  stopped daemons stay stopped. Four native boot/run adoption/removal combinations
  preserve daemon/network/firewall configuration and native init bytes, restore
  boot choice and remove generated controllers. Repeat with
  `tools/qemu/test-dockerman-lifecycle.sh`. All 16 checked payload files match
  source. Original daemon config restored, test Docker data/resources removed,
  native and adapter boot disabled/daemon off. Native dockerd package install/
  removal scripts retain their own network/firewall side effects; lifecycle
  tests explicitly retain that backend. Transfers cap at 256 MiB, individual
  responses 512 KiB, output 64 KiB and TTY sessions five minutes. TLS registries,
  GPU/rootless/plugin storage and physical hardware remain untested. Entry:
  42.3 KiB gzip; full tests: 204 unit/component and 312 ucode. Repository-wide
  type/syntax, lint, license, i18n and all size budgets pass.


- Dump1090 integration: the native 10.2 init passes obsolete
  `--html-dir` by default and the actual binary rejects it. Use an app-owned
  generated controller that retains native argument/configuration handling while
  omitting that unsupported HTTP argument; backend HTML serving remains a separate
  uhttpd instance. Preserve and identify obsolete/no-op options instead of claiming
  they work. Decode and report native JSON through narrow RPCs, with local network
  test frames and no browser CDN/tile/API dependency. Adopt/restore native boot
  state and keep stopped receivers stopped on apply/removal.


- Dump1090 verified 2026-11-12: 41 active settings and 12 preserved legacy
  options, bounded native aircraft/statistics, multiple instances and fixed
  service/log RPCs. Six ucode and two frontend tests pass. Four final installed
  APK browser tests pass: real loopback ADS-B decoding/CPR and raw TCP output,
  applied input-port/PID change, two isolated receivers, last-receiver removal,
  boot controls, diagnostics, German/Chinese accessibility and read-only ACLs.
  Standard test aircraft 40621d decodes to 38,000 ft near 52.266 N/3.939 E;
  realistic replay timing avoids native speed-plausibility rejection. Four boot/
  running adoption/removal combinations preserve receiver/network/firewall/
  uhttpd config and native init bytes, restore boot state and remove generated
  controllers. Repeat with `tools/qemu/test-dump1090-lifecycle.sh`; its native
  running fixture clears the rejected HTML argument. All eight immutable files
  and the generated controller match source. Original receiver config restored,
  both controllers stopped/boot disabled and test reports removed. Native HTML
  serving stays separate in uhttpd; no browser map/CDN dependencies are used.
  Physical SDR, tuner/IQ playback, Mode A/C and real Beast/MLAT/external feeds
  remain untested. Entry: 35.1 KiB gzip. Full repository tests: 206 unit/component
  and 318 ucode. Strict types, lint, licenses, translations, syntax and size pass.


- Email verified 2026-11-12: luci-app-email configures E-MailRelay 2.6,
  not an SMTP command-line client. Its native init opens procd instances before
  checking enabled; a disabled first section prevents a later enabled instance
  from starting (verified on target). Use an app-owned named-instance controller
  and validated literal argv for the unchanged native daemon, preserving its
  default daemon effective user and foreground operation. Authentication/TLS
  uploads create new versioned files; their option paths are staged via
  the host before use. Authentication and private keys stay owner-only; public
  CA files are group-readable by the native daemon for TLS trust loading. New
  spool directories need explicit group permissions after mkdir because rpcd
  runs with umask 077; POP reads message bodies as the daemon user. Status exposes metadata/counts, never credential file
  contents or stored messages. Only isolated local SMTP/POP fixtures are used
  for integration tests. Native boot state is adopted/restored. Eight ucode and
  two frontend tests, four final installed-APK browser tests and all four former
  boot/running lifecycle combinations pass. Actual STARTTLS/authentication,
  verified TLS forwarding, POP STLS/retrieval, staged versioned uploads and live
  port replacement pass. German/Chinese accessibility and read-only UCI/service/
  upload/cleanup denials pass. Ten immutable files plus generated controller
  match source. Original config restored, both controllers stopped/boot disabled,
  synthetic queues/uploads removed. Entry: 34.7 KiB gzip. Full repository tests:
  208 frontend and 326 ucode. Mutual TLS, remote providers, per-user POP, external
  filters/DNSBL and one-shot client delivery remain untested on target.


- EOIP verified 2026-11-12: native eoip 0.5-r2 accepts IPv4 only and uses
  16-bit tunnel IDs. Its init writes an interpolated after-start shell script,
  may delete duplicate UCI sections, and loses the daemon when it forks away.
  An independent app controller generates a private INI file, supervises the
  unchanged native daemon through its verified PID/start time and command path,
  and creates validated VLAN devices with literal argv. Adopt/stop only the
  owned native process; never use the native killall stop path. Preserve native
  config/boot choices and reject interface collisions and duplicate enabled IDs.
  Seven ucode and two frontend tests, four installed-APK browser tests and all
  four boot/running lifecycle combinations pass. Real Ethernet/GRE loopback
  capture, VLAN replacement, dynamic mode, multiple tunnels, last-tunnel removal,
  supervisor SIGKILL recovery and unrelated-process preservation pass. German/
  Chinese accessibility and read-only UCI/service denials pass. Eight immutable
  files plus generated controller match source; original native config restored,
  both controllers off/boot disabled, owned packet/device fixtures removed.
  802.1Q is built into the target kernel; depend on ip-tiny, not a nonexistent
  kmod-8021q. Declare `eoip` in manifest connectivityConfigs; the installed APK
  verifies the longer apply settle window. Browser and lifecycle tests pass
  again after that correction. Entry: 27.6 KiB gzip. Repository tests: 214
  frontend and 346 ucode.
  Physical MikroTik peers, WAN MTU/fragmentation, bridge integration and backend
  binary replacement while running remain untested.


- Example verified 2026-11-12, rewritten for 0.6: an independent SDK teaching app,
  not LuCI framework code. Three tabs show fields and a list of sections
  (Settings), a table (Devices) and an own ubus object with polling and error
  handling (From the router). It uses the isolated `nuci_example` UCI config, a
  declared conffile; `nuci.example` has `devices` and a bounded literal `echo`, no
  daemon and no shell. Password values stay masked in the form, but the config's
  read ACL still permits reading them: use synthetic data. Custom config survives
  package removal and reinstallation; repeat with
  tools/qemu/test-example-package.sh. The authoring guide links this reference.


- File Browser verified 2026-11-12 (ADR-0013): the upstream app browses the
  router filesystem, rather than managing a separate File Browser daemon.
  Implement narrow `nuci.filebrowser` methods with explicit privileged read/write
  groups, bounded binary chunks, session-owned upload state and atomic replacement.
  Keep `/etc/config` writes in host-staged settings pages; reject protected virtual
  paths, backing overlay writes and internal transfer state. File operations are
  immediate, not UCI changes; deletion is confirmed and nonrecursive. No cgi-io,
  broad file.exec grant or new HTTP transport is introduced. Ten ucode and two
  frontend tests, four installed-APK browser tests and real removal/reinstallation
  pass. A 1 MiB+17-byte binary round trip, Unicode/hidden/symlink paths, all 1105
  paged entries, session isolation, cancellation, atomic replacement and confirmed
  removal pass. Native bind aliases and relocated UCI roots are protected.
  Content I/O uses a fixed 3-second helper with 1-second force-kill grace.
  German/Chinese accessibility, contrast and read-only UI/seven-method denials
  pass. Removal cleans unfinished staging while preserving committed files.
  Ten installed files match source; core configs are unchanged and owned fixtures
  are removed. Entry: 32.5 KiB gzip. Repository tests: 214 frontend and 346 ucode.
  Files cap at 256 MiB; Blob downloads use client memory and are not snapshots.
  External parent moves can require manual reserved-stage cleanup.

### Phase 25 — OpenWrt 25.12.7 and one set of components (0.6)
- Target 25.12.7 (`tools/openwrt-version`); all packages are 0.6.0-r1.
  `rpcd-mod-nuci` requires the ucode library of 25.12.7 (regex flag, §5), which
  `apk` upgrades on older 25.12 images.
- Every app and core page was reviewed against its 25.12.7 backend, moved to
  the shared components (ADR-0018) and looked at in zoomed screenshots (390,
  768 and 1440 px, light and dark, English and German).
- Guards against drift: ESLint rules (`tools/eslint/nuci-ui.js`),
  `tools/check-versions.mjs`, `tools/ucode-regex.mjs`, and
  `e2e/tests/layout.spec.ts`, which opens every page of the menu and fails on
  overflow, cut or squeezed text and missing icons.
- Findings that apply to every app:
  - Installing a package starts and enables its daemon. Specs begin with
    `stopService()` (`e2e/lib/service.ts`) or list the service in
    `tools/qemu/files/etc/uci-defaults/99-nuci-lab`.
  - A versioned dependency on a library carries its ABI name
    (`libucode20230711`), and a virtual one (`ip`) no package at all; the
    build service only knows real, unversioned names (`nuci-app-asu`
    translates them).
  - rpcd runs with umask 077, procd with 022. `run-job` switches to 022 for
    init scripts and `apk`: a stock script's `mkdir -p` would otherwise lock a
    daemon with its own user out of its directory. All other jobs keep 077.
  - Installing *or upgrading* a backend starts its stock service again, also
    next to an app's own controller (`/etc/init.d/nuci-*`). Start has to
    retire the stock service, not refuse (ADR-0016, ADR-0017 apps do).
  - `time()` and file times are whole seconds: "changed after the start"
    needs a second of tolerance.
- **Status:** see [HANDOVER.md](HANDOVER.md) for what was tested and what was
  not. Verified on armsr/armv8 only.

---

## 10. Rules for agents working in this repo

1. **Verify on the target, not from memory.** ubus method names, ACL semantics,
   rpcd ucode plugin API and apk flags change between releases. Before writing
   code that depends on them, run it on the QEMU box (`ubus -v list`,
   `ucode -h`, `apk --help`) and record fixtures. If something in this file
   disagrees with the running 25.12 router, the router is right; fix this file.
2. **Never depend on LuCI.** Don't install `luci-*` on the lab box except in a
   separate throwaway instance for comparison. Don't import LuCI JS. Don't call
   the `luci` ubus object.
3. **Keep the layering.** Pages don't call `fetch`; `@nuci/rpc` doesn't import
   Svelte; `@nuci/ui` doesn't know page-specific uci layouts.
4. **Every uci-writing page goes through `@nuci/uci` staging + apply protocol.**
   No direct `uci.commit` from a page.
5. **Every new ucode method ships with:** `args` schema, ACL entry, a host test,
   a recorded fixture, and a typed wrapper in `@nuci/rpc` (core) or in the
   app's `src/api.ts` (first-party apps; core never imports apps).
6. **Don't widen ACLs to make a feature work.** Add a narrow `nuci.*` method
   instead of granting `file.exec` on arbitrary paths.
7. **Add an ADR** (`docs/adr/NNNN-title.md`) for any change to §2 or §3.
8. **e2e before merge** for anything touching apply/rollback, login, or network
   pages. Unit tests alone are not enough there.
9. **Size budget is a test.** If a PR breaks `pnpm size`, split the chunk or
   drop the dependency; don't raise the budget without an ADR.
10. **Sandbox and secrets:** lab root password and any signing keys live in
    `tools/qemu/.env` (gitignored); never commit them, never bake them into images
    pushed anywhere public.
11. **Leave the repo runnable.** `pnpm install && pnpm test && pnpm build` must
    pass on `main` at all times.

---

## 11. Open questions (answer and move to §2)

- **After 0.5**: sequential LuCI application coverage is authorized (2026-11-10);
  track the official upstream inventory and each port in `docs/app-ports.json`.
  Implement apps independently through the SDK, without LuCI code or runtime dependencies.
  Existing app directories indicate implementation, not verified feature parity.
  Start with frps, then pending entries in inventory order. Further work includes (banip, mwan3, acme,
  statistics/collectd); native arm64 builds via the buildroot; UI changes
  from the design request.
- (Non-root users: decided in ADR-0006, D17.)


File Manager implementation (ADR-0014): depend on File Browser's protected
path/transfer libraries rather than fork them. Expose separate nuci.filemanager
ACLs. Limit the text/hex editor to 1 MiB and guard saves by the opened revision.
Keep layout preferences in browser storage. Metadata changes use numeric IDs,
ordinary permission bits and a timed descriptor-checked helper. Duplicate with
bounded detached jobs, preserving links without following them, staging inside
a private destination-side directory and publishing only a complete copy.
Cancellation and package removal must clean owned partial copies without
removing committed destination files.


- File Manager verified 2026-11-12: shared File Browser paths/transfers with
  independent read/write ACLs; text/hex editor (1 MiB), bounded worker search,
  numeric ownership/ordinary permissions and staged recursive duplication.
  Eight ucode and three frontend tests, four installed-APK browser tests and
  package removal/reinstall preservation pass. Real text/BOM/binary changes,
  stale-save rejection, malformed hex, pathological-regexp termination, UID/GID,
  recursive copy/cancel, batch removal and persisted keyboard-resizable layout
  are verified. Refresh browser metadata after an editor save. German/dark,
  Chinese/light accessibility and all 12 read-only write denials pass. All eight
  payload files match source; 24 recorded calls cover 16 RPC methods. Removal
  preserves published files and unrelated File Browser transfers. Core config
  hashes unchanged, owned fixtures removed. Entry: 56.1 KiB gzip. Repository:
  217 frontend and 354 ucode tests. No NFS or hostile-root concurrency claim.

Fwknopd implementation: retain the native foreground procd service. A target
browser test demonstrates that its UCI reload rewrites configuration without
reloading keys when argv is unchanged: old keys still authorize after apply.
Add a small procd marker whose reload trigger restarts only a running native
service. A stopped native service stays stopped; its boot choice is untouched.
The target backend is fwknopd 2.6.11-r1 and uses nft-backed iptables. Keep UCI
configuration staged, declare fwknopd as connectivity-affecting, validate the
native global-first section order, and distinguish raw-file mode from UCI
configuration. Key generation and QR export must use fixed argv, bounded data
and private temporary files; never put keys in process arguments or status.
Custom access-file includes stay canonically within /etc/fwknop and are bounded
by file/depth/byte limits. Test real authenticated SPA and temporary firewall
rules with synthetic loopback-only keys, leaving the original configuration,
boot choice and firewall intact.

Fwknopd target finding: qrencode 4.1.1 advertises PNG in its help but is built
without PNG support. Use its compact inline SVG output as a base64 SVG image,
with no DOM markup insertion or external document references. The native client
requires an explicit `-E` args path with `--no-home-dir`, even when
`--no-save-args` is also supplied. uHTTPd requires the synthetic HTTP canary to
be world-readable (keys/config files remain private). A real loopback SPA opens
and expires a three-second native iptables rule.


- Fwknopd verified 2026-11-12: seven ucode and two frontend tests, four
  installed-APK browser tests and four native boot/running package combinations
  pass. Real loopback encrypted/HMAC SPA grants and expires HTTP access, rejects
  wrong keys/ports, and applied key rotation revokes old keys. SVG QR, raw/key
  includes, connectivity settle timing, translated accessibility and read-only
  UCI/service/key-generation denials pass. Keep the native foreground service;
  a small procd marker is necessary because native reload keeps old keys when
  argv is unchanged. Hold its native init lock across running-check/restart;
  stopped services stay stopped and native boot choice is untouched. Match boot
  status to S[0-9][0-9]fwknopd so the marker is excluded. Package operations
  preserve PID/config/init/rules and remove the marker. All six files match
  source; seven recorded calls cover five methods. Original configs restored,
  native off/boot disabled and owned listeners/chains/keys/includes removed.
  Entry: 38.0 KiB gzip; repository tests: 219 frontend and 361 ucode. No WAN,
  NAT/forwarding, GPG, command-execution or physical Android validation claimed.

HD Idle implementation: the native 1.05 C backend processes only whole disks
named sd[a-z]+ and already runs in the foreground under procd (-d). Keep its
native service/configuration generator. All known changes are reflected in its
argv. Read sysfs and /proc/diskstats without issuing disk power queries. Convert
seconds/minutes/hours/days with an INT_MAX bound; zero disables automatic
spindown. Preserve ordering: later enabled entries for the same disk win.
The primary ARM lab cannot hot-plug a controller. tools/qemu/storage-lab.py
syncs and briefly pauses it for an isolated disk copy, resumes it in finally,
and boots a separate two-CPU VM with a disposable rotational SCSI disk. Use the
storage VM's own ports and SCSI-command trace for hd-idle verification; never
issue spindown commands against the router's root disk or host disks.


- HD Idle verified 2026-11-12: five ucode and two frontend tests, four installed
  APK browser tests and four native boot/running package cases pass. An isolated
  ARM copy with a disposable 16 MiB rotational SCSI disk proves successful
  STOP UNIT ioctl delivery, idle timing, I/O reset, ordering precedence and
  zero-delay suppression. Keep the native foreground service; no adapter needed.
  Staging/overflow, apply while stopped, boot actions, German/dark, Chinese/light
  accessibility and read-only UCI/service denials pass. All five files match
  source; three recorded calls cover two methods. Original config restored,
  native off/boot disabled, owned files removed. Primary resumed after a
  1.15-second copy pause; isolated two-CPU VM remains for subsequent tests.
  Entry: 35.2 KiB gzip. Repository: 221 frontend and 366 ucode tests. No physical
  power/spindle, bridge, hot-unplug or real-failure claims. Functional e2e needs
  the explicit storage fixture; other targets skip only that hardware case.

IRQ Balance implementation: retain native irqbalance 1.9.5 foreground procd and
its reload trigger; settings are reflected in argv/environment. The native
parser rejects zero cache level and zero interval despite LuCI's uinteger
validator. Configure only the named irqbalance section (the native init reads
that name), preserve other sections, validate excluded CPU IDs against the
snapshot and bound IRQ lists. Status reads a bounded /proc/interrupts snapshot
and per-IRQ requested/effective affinity lists; no manual affinity-write RPC.
Use the isolated two-CPU storage VM for real native balancing tests, snapshot
and restore its existing affinity masks, and leave the primary VM untouched.

- IRQ Balance verified 2026-11-12: six ucode and two frontend tests, four final
  installed-APK browser tests and four native boot/running package cases pass.
  Actual two-CPU QEMU balancing respects CPU/IRQ exclusions, moves eligible IRQs
  and reloads applied changes. Keep native foreground procd; no adapter needed.
  Staging/validation, boot controls, apply while stopped, German/dark and
  Chinese/light accessibility and real read-only UCI/service denials pass.
  Five installed files match source; three recorded calls cover both methods.
  Original config and requested affinity masks restored, native off/boot disabled.
  Package operations preserve PID/boot/config/init and core configuration. Entry:
  32.9 KiB gzip; repository totals: 223 frontend and 372 ucode. Functional e2e
  requires the isolated SMP fixture; no physical hardware/hotplug/throughput claims.

Keepalived implementation: retain native 2.3.3 foreground procd, generated
/tmp/keepalived.conf and SIGHUP reload. Host-staged schema lives once under the
app's root/usr/share/nuci and is also imported into the frontend. Native flag
options are presence-based: store null for off, not the string 0. Use the native
nb_get_retry spelling; upstream UI retry and virtual-server rise/fall are ignored
by the target generator and are not presented as working controls. Peer sync
settings require the optional native keepalived-sync package; no LuCI dependency.
Status projects notification state and bounded JSON counters without keys.
Snapshots run asynchronously, using keepalived --signum=JSON and the verified
procd parent PID. Direct file saves are limited to 16 KiB and scoped directories,
with atomic replacement and stale-content guards. Private file reads need write
ACL; notification text alone may be read with read ACL. Native VRRP probes use
an owned veth/network namespace and restore configuration, never LAN/WAN paths.

- Keepalived verified 2026-11-13: 14 staged section types and 113 field
  definitions, seven ucode/two frontend tests, six final installed-APK browser
  cases and four native boot/running package cases pass. Native foreground
  procd and SIGHUP need no adapter. Actual unicast VRRP priority failover and
  reclaim retain the parent PID; counters, notifications, static routes,
  alternative-file/script MASTER/FAULT/recovery and native IPVS TCP health
  membership work. Staging, connectivity settling, boot actions, apply while
  stopped, private imports/modes/stale guards, German/dark, Chinese/light
  accessibility and read-only UCI/service/private-file denials pass. Package
  operations preserve PID/boot/config/init, user files and core configuration.
  Seven installed files match source; eight recorded calls cover six methods.
  Native off/boot disabled, original configs restored, owned processes, links,
  namespaces, VIP/routes/IPVS and files removed. Entry: 45.3 KiB gzip. Repository
  totals: 225 frontend and 379 ucode. The stock binary lacks BFD; do not expose
  it as functional. Physical/multicast/IPv6 HA, VMAC, SMTP/AH, SSH sync, other
  health modes and forwarded client traffic/throughput remain untested.

KSMBD implementation: retain native ksmbd.mountd --n foreground procd and its
hard reset on global changes; applying settings disconnects clients. Native
config_get_sane does not actually sanitize its destination variable. Reject
sed replacement delimiters/ampersands/backslashes in global descriptions and
INI section/line injection in shares. Use explicit forbidden-character tests
rather than JavaScript-style bracket regexes in ucode. Logical UCI networks
are space-separated; empty means native lan. A regular /etc/ksmbd/ksmbd.conf
intentionally overrides generated settings and must be preserved/reported.
Template edits are scoped, atomic, stale-content guarded, bounded to 16 KiB,
and retain all four native placeholders; direct saves require an explicit
native Restart. Account reports expose only names, never password hashes.
The target BusyBox modinfo has no -F option: parse normal vermagic output.
Guest SMB upload/download already works with native 3.5.6 and kernel 6.12.71;
use samba4-client with an owned temporary directory for package/browser tests.

- KSMBD verified 2026-11-13: five global and eleven share settings, six ucode
  and two frontend tests, four installed-APK browsers and four native boot/run
  package cases pass. Real guest/authenticated SMB transfers, read-only/guest
  restrictions, 0640 creation masks, hard-reset apply, template regeneration,
  cancellation/validation, connectivity settle, boot actions and apply while
  stopped pass. German/dark, Chinese/light accessibility and real read-only
  UCI/service/template-write denials pass. Keep native foreground/kernel service;
  no adapter. Package cycles preserve PID/kernel state, boot/config/init,
  template, password database and core config. Five payloads match source;
  seven recorded calls cover five methods. Original state restored, native
  off/boot disabled, module unloaded and owned user/share fixtures removed.
  Entry: 32.6 KiB gzip; repository: 227 frontend and 385 ucode tests. Physical
  storage, legacy/IPv6/discovery, force-root/inherited ownership, unload failures
  and custom regular configs remain untested. Use NuCI's user API for fixtures:
  stock BusyBox has no adduser applet. Cached SDK direct rules accept an explicit
  CONFIG_PACKAGE_nuci-app-<id>=m for a newly linked package. Without a feed index,
  its noarch APK lands in bin/targets/x86/64/packages, with runtime dependency
  metadata intact; verify the installed payload and ordinary APK dependencies.

RSSI LED implementation: native led.iface references a system.rssid section,
whose dev selects the physical wireless netdev. The legacy rssileds init has
per-device PID files, backgrounding and no reload trigger; changing/removing a
dev leaves old instances behind under a naive restart. Use a generated procd
controller with the unchanged foreground native binary, validated argv files,
a system reload trigger and running-only reconciliation. Adopt verified legacy
PID-file instances and save its original boot choice. On removal transfer an
active controller back to the stock service, restore original native boot,
and leave a stopped controller stopped. Never adopt manually launched processes
without native PID-file ownership. Document this in ADR-0015 before shipping.
Keep all non-RSSI system options intact; expose monitors and LED profiles
independently so references are explicit. Thresholds are quality percentages;
refresh is microseconds; brightness clamps (quality + offset) * factor to 0..255
inside the configured inclusive quality range, otherwise zero. Validate signed
integer arithmetic against native overflow. Use mac80211_hwsim plus uleds for
real native daemon tests without physical radio/LED claims.

- RSSI LEDs verified 2026-11-13 (ADR-0015): seven ucode/two frontend tests,
  four installed-APK browsers, extra read-only system-UCI denial and four native
  boot/running combinations (two cycles each) pass. Real hwsim quality 70/70
  drives kernel uleds brightness 100, signed scaling 180, range-off 0 and clamp
  255. Device changes kill old PIDs; stop-to-zero, stopped apply, staging,
  preview/overflow/reference guards, boot controls and translated accessibility
  pass. The generated controller adopts verified legacy PID-file processes,
  reconciles system changes while active and transfers an active engine back
  to stock on removal. Original boot is restored; stopped LED brightness 77 is
  untouched by package cycles. Seven persistent APK files plus generated init
  match source; four calls cover two methods. Original system restored, native/
  controller off/boot disabled, owned simulated devices/processes/profiles
  removed and uleds unloaded. Entry: 32.0 KiB; repo: 229 frontend, 391 ucode.
  Functional e2e requires rssi-lab.sh with hwsim/uleds and NUCI_RSSI_LAB=1.
  No physical RF/LED, hotplug or real-failure claims. Never write LED state in
  prepare/adopt while stopped; activation alone takes hardware ownership.

Switch LED implementation: legacy swconfig exposes switch0/switch1 as LED
kernel triggers only on compatible hardware. The app has no swconfig or LuCI
runtime dependency; discover capabilities from each LED's trigger list. Port
masks are u32, speeds are u8 filtered by native low four bits (unknown/10/100/
1000 Mbps). Accept canonical decimal or 0x hex, not ambiguous leading-zero
numbers. Stage system.led profiles and preserve unrelated options. A small
procd marker reconciles only valid supported switch profiles on system apply;
it never invokes the global legacy LED script or touches unsupported LEDs.
Kernel triggers keep running when the UI package is removed. Preserve current
state when already equal; validate before writes and attempt to restore the
prior trigger/attributes on failure. QEMU lacks a legacy switch: report it
honestly, test unsupported behavior on target and supported writes in fixtures.

Shared LED ownership amendment to ADR-0015: RSSI stop clears a recorded LED
only while its current kernel trigger is none (or trigger selection is absent).
If another manager has selected timer/switch/etc., leave that new owner intact.
This prevents system-apply ordering from letting RSSI cleanup disable a newly
selected kernel trigger during conversion between installed LED apps.

Switch LED ownership: keep a bounded private runtime ledger. Removing/converting
an owned profile clears only its still-active switch trigger and brightness;
a foreign trigger is preserved. Package removal forgets the ledger without
changing hardware, so the kernel trigger continues. Unsupported saved profiles
remain intact and do not acquire ownership.

RSSI ownership fix reverified: rebuilt APK d4965ea77045 passes all four
browsers and all eight lifecycle cycles. A real timer trigger selected while
RSSI runs survives Stop. The regression fails against the prior implementation
and passes after the fix. Installed payload matches source; contract refreshed.

- Switch LEDs verified 2026-11-13: seven ucode/two frontend tests, all four
  installed-APK browsers and two package cycles pass. Staged conversion preserves
  unrelated LED options; native u32/u8 bounds, port/speed previews, deletion,
  unsupported LED brightness 77 preservation, translated accessibility and
  read-only system-UCI/control denial pass. Supported/idempotent writes, partial
  failure recovery and owned/foreign trigger release pass in filesystem fixtures.
  QEMU has no legacy swconfig hardware; no physical link/speed/LED claim. Seven
  installed files match source; three calls cover both RPC methods. Original
  system/core/native files restored; owned hwsim/uleds fixtures removed and uleds
  unloaded. Kernel triggers survive UI removal; ownership ledger is forgotten.
  APK 5bd7ca4ea746, entry 27.8 KiB; repo 231 frontend/399 ucode. All lint,
  strict, syntax, build and size checks pass. Next pending app: ledtrig-usbport.

USB-port LED implementation: depend on the stock kmod-usb-ledtrig-usbport and
use the native usbport trigger. Stage system.led profiles through the host;
normalize legacy root port IDs (1-2 to usb1-port2), support nested hub ports,
preserve absent saved ports and all unrelated options. Enumerate hub maxchild
and LED trigger capabilities from sysfs without LuCI objects. Reconcile selected
ports with explicit 0/1 values, retain kernel ownership across UI removal and
release removed profiles only while usbport still owns them. Missing hardware
is retained/skipped. Test real kernel output with an isolated QEMU xHCI USB
controller, virtual device attachment and a userspace LED; no physical claims.

USB LED lab: start an isolated copy with storage-lab.py --usb --directory
/tmp/nuci-usb-lab --ssh-port 2224 --http-port 8082. The ARM stock kernel already
supports this xHCI controller; install kmod-usb-ledtrig-usbport and
kmod-leds-uleds there, load both modules, then usb-led-lab.sh start. Run the
app-ledtrig-usbport browser file with NUCI_SSH_PORT=2224, NUCI_HTTP_PORT=8082
and NUCI_USB_LAB=1 (NUCI_E2E_TIMEOUT_SCALE=3 on a contended host). The browser
owns its virtual USB device IDs, including a nested hub; test-usb-led-package.sh
verifies inactive/active kernel state across two cycles each. Stop the owned LED
with usb-led-lab.sh stop, unload uleds and terminate only the private VM. Native
port attribute reads include a trailing NUL byte; the backend strips it before
validating exact 0/1 values. A regression fixture includes those actual bytes.

- USB-port LEDs verified 2026-11-13: eight ucode/two frontend tests, four
  installed-APK browsers and four inactive/active kernel package cycles pass.
  A real kernel usbport trigger drives uleds brightness 255/0 for selected
  virtual USB devices, ignores unselected ports, handles changed/empty selections
  and nested hub refresh/hotplug, and releases deleted profiles. Unknown options
  and missing ports are retained. German/dark, Chinese/light, editor AXE and
  read-only UCI/apply denial pass. Kernel trigger, observed port bits, brightness
  77/255 and native/system/core hashes survive UI removal/reinstallation. Seven
  payload files match source; three calls cover both methods. Owned USB devices,
  LED, fixtures and isolated VM are removed; primary/storage labs stay running.
  APK 585f02ccab1d, entry 28.0 KiB; repo 233 frontend/407 ucode. Lint, strict,
  syntax, build and size pass. Under host contention the initial parallel
  frontend run had unrelated timeouts; the complete serial rerun passes with
  a 30-second test scheduling allowance. Browser scale was 3. New hubs require
  explicit Refresh after their port attributes appear; no physical USB/LED
  claims. Next pending app: librespeed.

LibreSpeed implementation: use the stock librespeed-common 1.0.0-r2 native
librespeed ubus object (start/stop/status/result/history/config), its detached
measurement runner, scheduler and aggregation. It has no LuCI dependency; no
replacement daemon/controller is needed. Stage all thirteen UCI options through
the host. Preserve unknown options and disabled schedule/history settings. Show
actual cron/next runs, raw versus daily history, comparable-period summaries,
filters and bounded/paged tables. Display native process-group stop and errors.
Live rates from interface counters include other traffic. Starting a test or
scheduling one saturates the connection; say so beside those controls. Test with
a private local librespeed-go server and loopback binding, not public internet
measurements. App package removal must preserve native jobs, cron, config and
history. Limit history requests to 5000 entries and state that bound.

- LibreSpeed verified 2026-11-13: eight frontend model tests, five final-APK
  browsers and four idle/active native package cycles pass. The stock common
  backend supplies all six methods; nine recorded calls include a completed
  local measurement and cancellation. Real loopback download/upload, process-
  group stop/child cleanup, thirteen-setting staging, actual cron/next runs,
  raw history, filters/pagination/charts, native daily aggregation and disabled
  schedule/history round trips pass. German/dark, Chinese/light, editor AXE,
  read-only start/stop/UCI denial and a read-only settings dialog pass. Native
  runner/client PIDs, cron, history, config/backend/core hashes survive UI
  package cycles. Three payload files match source. Stop waits for a published
  native PID because its lock can appear first; lifecycle fixtures also wait
  for it and retry cancellation during cleanup. Native config/cron/state and
  the test server's original disabled config are restored; owned fixtures and
  local server process are removed. APK 429f897d3254, entry 47.6 KiB. Targeted
  lint/format/strict, license/i18n, model tests, build/size and installed-package
  checks pass; no shared runtime code changed. No real WAN/TLS/IPv6/Rust-client
  or large-history performance claim. History requests cap at 5000, tables at
  50/page; daily archives lose per-server/interface dimensions. Next: libreswan.

Cross-app IP utility dependency: EoIP needs the shared ip capability, rather
than the ip-tiny implementation. Depend on +ip so it can coexist with native
backends such as Libreswan that require ip-full. Preserve the EoIP implementation
and verify its native tunnel/package round trip with ip-full before proceeding.

EoIP provider compatibility verified: APK f4802c96ebd9 depends on ip, allowing
Libreswan 4.12-r4/ip-full to coexist. All four installed-APK browsers (real
Ethernet/VLAN traffic) and four boot/running lifecycle combinations pass on the
isolated ARM router with ip-full. Native config/init and boot restoration
invariants remain intact; helpers now support an explicit secondary SSH port.

Libreswan implementation (ADR-0016): retain the native foreground 4.12 pluto
engine, NSS store and standard control socket, but use a bounded independent
validator/renderer and private config/secrets under an app-owned procd controller.
The stock generator demonstrably emits 0644 PSK files; do not use its shell RPC
status parser (eval/temp-file leaks) or reproduce its proposal truncation and
reload-to-initiate behavior. Validate candidates with native addconn before any
active restart. Apply while stopped stays stopped; active changes reconnect SAs.
Respect add/start mode. Adopt only a verified procd-owned native engine, save its
boot choice and restore/transfer correctly on removal. Preserve native NSS/user
includes; secure managed credentials. Declare libreswan in connectivityConfigs.
Use fixed argv jobs and key-free bounded status; never expose raw secrets/logs.

- Libreswan verified 2026-11-13: five frontend and thirteen ucode tests, strict
  checks, lint/license/i18n, native syntax, build and size pass. All five final
  installed-APK browser cases pass, including real IKEv2/PSK encrypted IPv4
  traffic, private 0600 credentials, reference guards, protected staging/apply,
  stopped/passive state, runtime Up/Down, translations, accessibility and ACLs.
  Eight install/removal cycles across all native boot/running combinations
  preserve configuration/NSS/core hashes and restore native boot/runtime state.
  Thirteen payload files match source; ten target calls cover all three methods.
  Global and per-tunnel NFLOG rules are verified on the target kernel, with
  table cleanup on removal. Native libreswan-nftables cannot co-install with
  libreswan in 25.12 (duplicate versioned openswan provides); NuCI's own bounded
  inet NFLOG table only logs. Filtering/forwarding stays in the core Firewall UI;
  native VTI/user hooks remain. See ADR-0016. The final APK is 0575c512065f
  (37.7 KiB gzip). Physical WAN/NAT, IPv6/IKEv1/RSA, routed VTI/XFRM and rekey/link
  failure timing remain untested. Owned peer/namespace/link/address/route/files
  are removed and original app state restored. Next: lldpd.

LLDP port: retain stock lldpd 1.0.22 and its procd/reload/configuration behavior.
Use independent bounded json0 parsing for native neighbors, local chassis,
interfaces and statistics; native feature text detects unavailable SNMP builds.
Expose all 42 native settings and validated custom-TLV records through host
staging; keep unknown options and extra native include files. Runtime actions
are fixed-argv jobs. No replacement daemon/controller or LuCI RPC dependency.

- LLDP verified 2026-11-13: five frontend/seven ucode tests, strict checks,
  lint/license/i18n, native syntax, build/size pass. All five final-APK browsers
  pass: real isolated native LLDP peer, live receive counters, peer-observed
  hostname and custom OUI/payload, staging/cancellation/validation, preserved
  unknown options, search/details/statistics, service/boot controls and TLV
  removal. English/German/Chinese accessibility and read-only ACL/dialog checks
  pass. Four idle/active removal/reinstallation cycles preserve the native
  procd PID/discovery, boot choice and config/include/init/binary/core hashes.
  Six payload files match source; ten recorded calls cover both app methods.
  APK 9234c82196d4 is 38.1 KiB gzip. Native foreground lldpd has no PID file:
  lifecycle checks use procd's instance PID. The fixture owns a separate
  start-stop-daemon launcher PID and waits for its namespace to empty on cleanup.
  Physical/proprietary-protocol/PoE peers and SNMP remain untested. Target lldpd
  lacks SNMP; AgentX is retained read-only with an explanation. Owned peer,
  namespace, veth/addresses and fixtures are removed; native state is restored.
  Next: lorawan-basicstation.

Basic Station implementation (ADR-0017): retain native UCI generator/init
functions and station binary. An app-owned rc.common adapter sets umask 077
before sourcing the stock init; do not copy/reimplement its generator. Protect
runtime credential files and UCI, redact key/token-bearing log lines, keep
status key-free, and provide narrow public-certificate storage only. Preserve
unknown options and native radio/RSSI/TX LUT references. Adopt verified procd
ownership, save native boot and restore/transfer on removal. Prove LNS
protocol interaction independently of unavailable physical USB radio hardware.

- Basic Station verified 2026-11-13 (ADR-0017): five frontend/nine ucode tests,
  strict checks, lint/license/i18n, syntax and build/size pass. All six final-APK
  browsers pass: actual LNS WebSocket discovery/version, server TLS, native
  authorization token, mutual client-certificate TLS and authenticated CUPS
  no-update interaction without a concentrator. Staged RF/RSSI/gain references
  generate the expected native JSON; certificate/key/token flows, log redaction,
  service/boot, translations, accessibility and ACLs pass. Eight install/removal
  cycles cover four native boot/running combinations, actual active LNS exchange,
  boot/state restoration and UCI/certificate/init/binary/core hashes. A manual
  stock station PID survives refused start/adopt actions. Nine payload files
  match source; twelve calls cover all five methods; full ucode suite: 436 pass.
  APK 8d189f0ed9cc is 38.2 KiB gzip. Native logs/backups are 0640 but stay private
  under the root-owned 0700 runtime; generated credentials/UCI/certificates are
  0600. Physical LoRa/RF/PPS and firmware replacement remain untested. Original
  inactive config/runtime/boot and certificate state are restored; owned
  protocol server, synthetic PKI and all test/probe fixtures are removed.
  Next: lxc.

LXC port uses the native LXC 7 CLI. Container inspection is synchronous with
bounded calls. Image catalog refresh, download and lifecycle operations run as
detached jobs so they can outlive the RPC request. Repository and storage
thresholds use host UCI staging. The first creation initializes missing native
storage directories and rejects linked path components. Editing a stopped
container replaces its native config atomically after checking its revision.
Lifecycle operations and native config access require a root session even if
the app administration ACL is delegated. The administration ACL can change
which image repository root uses. Grant it only to administrators trusted to
choose that repository.

On an OpenWrt test router booted under TCG with the app inventory installed,
`nuci.apps list` took over 18 seconds after rpcd reload during host contention.
The shared reload helper allows 30 seconds for the readiness call and checks
that the object was registered again. Native OpenWrt BusyBox lacks `timeout`,
so the LXC port depends on `coreutils-timeout`.

- LXC verified 2026-12-06 on OpenWrt 25.12.0 ARM64 with native LXC 7.0.0.
  Seven installed-APK browser tests pass. They cover stopped configuration
  edits, start, freeze, resume, stop, confirmed deletion, staged settings,
  a real Alpine download into fresh storage, translations, accessibility
  and both delegated and read-only access. Two package cycles retain the
  explicitly installed backend and preserve native configuration and data.
  The running container keeps its PID. Six installed app files and the
  rpcd reload helper match their builds. Eleven target calls cover all
  seven app methods. Three frontend and five focused ucode tests pass,
  with 441 ucode tests passing across the repository. The entry is 29.0 KiB
  gzip. Native reboot, other architectures and custom mirrors remain untested.

- Mosquitto verified 2026-12-06 on OpenWrt 25.12.0 ARM64 with native
  mosquitto-ssl 2.0.23-r1. Stock `/etc/init.d/mosquitto` generates
  `/tmp/mosquitto.generated.conf` and leaves `/etc/config/mosquitto` mode 0644;
  `nuci-app-mosquitto` wraps it with a thin `umask 077` `rc.common` adapter
  (ADR-0017 pattern) so both files stay 0600 root-only while preserving native
  generation and reload triggers. Bridge `psk` and `identity` must be paired
  (Mosquitto 2.0 rejects `bridge_psk` without `bridge_identity`), and musl ERE
  repetition bounds stay ≤ 255. Four installed-APK browser tests pass, including
  real loopback MQTT publish/subscribe on primary (1883) and extra (1885)
  listeners, 0600 file checks, persistence, bridge validation/masking, unknown
  UCI option preservation, service/boot controls, German/dark and Chinese/light
  WCAG 2.1 AA accessibility, and read-only ACL denials. All four native
  boot/running adoption/removal cycles (2× each) plus foreign manual broker
  refusal pass (`tools/qemu/test-mosquitto-lifecycle.sh`) with intact native
  init/binary/stock/UCI/core hashes. All nine installed files match source;
  `nuci-app-mosquitto-0.6.0-r1.apk` (SHA-256 `22b8bec5e669`) entry is 44.7 KiB
  gzip; two frontend and five focused ucode tests pass (446 ucode tests across
  the repository). Live WebSockets, remote TLS/PSK bridges, `mosquitto-nossl`
  and `auth_plugin` remain untested. Next: natmap.

- NATMap verified 2026-12-06 on OpenWrt 25.12.0 ARM64 with native natmap
  20260214-r1. Stock `/etc/config/natmap` is already 0600 and `/etc/init.d/natmap`
  cleanly manages procd instances and `/var/run/natmap/<pid>.json` status files,
  so no adapter is needed. `nuci.natmap status` reads bounded root-owned per-PID
  mapping JSON and interface names without widening file/service ACLs. Four
  installed-APK browser tests pass (`e2e/tests/app-natmap.spec.ts`), including a
  real RFC 5389 UDP STUN responder populating live external IP/port in the UI,
  real `notify_script` invocation, service/boot controls, German/dark and
  Chinese/light WCAG 2.1 AA accessibility, and read-only ACL denials. Stopped
  and running package preservation cycles (`tools/qemu/test-natmap-package.sh`,
  2× each) keep the running natmap PID and native/UCI/core hashes intact. All
  five installed files match source; `nuci-app-natmap-0.6.0-r1.apk` (SHA-256
  `c8410e7bd3df`) entry is 34.4 KiB gzip; two frontend and three focused ucode
  tests pass (449 ucode tests across the repository). TCP mode, IPv6, random
  port ranges and live forwarded traffic remain untested. Next: nextdns.

- NextDNS verified 2026-12-06 on OpenWrt 25.12.0 ARM64 with native nextdns
  1.50.2-r1. Stock `/etc/config/nextdns` is already 0600 and `/etc/init.d/nextdns`
  manages procd with a UCI reload trigger, so no adapter is needed. `nuci.nextdns`
  exposes `status`, bounded NextDNS-only `log` (`logread -e nextdns -l 200`,
  avoiding global `log.read` ACL) and detached `service` controls. Target probes
  confirmed that `hardened_privacy` in UCI is ignored by `nextdns config` (kept
  untouched, not exposed) and that setting a non-zero `cache_size` with
  `setup_router=1` switches NextDNS from `127.0.0.1:5342` behind dnsmasq to `:53`
  directly and re-commits `/etc/config/dhcp` on start/stop. Four installed-APK
  browser tests pass (`e2e/tests/app-nextdns.spec.ts`), including real
  conditional DNS forwarding to a local UDP stub (7 ms), live Logs tab showing
  startup and logged query lines, unknown UCI option preservation, semantic
  `dhcp.@dnsmasq[0]` restoration, service/boot controls, German/dark and
  Chinese/light WCAG 2.1 AA accessibility, and read-only ACL denials. Stopped
  and running package preservation cycles (`tools/qemu/test-nextdns-package.sh`,
  2× each) keep the running nextdns PID and native/UCI/core hashes intact. All
  five installed files match source; `nuci-app-nextdns-0.6.0-r1.apk` (SHA-256
  `0957fde718ce`) entry is 34.5 KiB gzip; two frontend and three focused ucode
  tests pass (452 ucode tests across the repository). Public nextdns.io DoH,
  conditional per-host profiles and captive-portal detection remain untested.
  Next: nut.

- NUT verified 2026-12-06 on OpenWrt 25.12.0 ARM64 with native NUT 2.8.4-r1
  (`nut-server`, `nut-upsmon`, `nut-upsc`, `nut-web-cgi`, `nut-upscmd`,
  `nut-driver-dummy-ups`). Stock `/etc/config/nut_{server,monitor,cgi}` are
  already 0600 and stock init scripts write 0640 group-owned runtime files with
  reload triggers, so no adapter is needed. `nuci.nut` exposes `status` (procd
  state, `/lib/nut` drivers, SSL detection, live `upsc` telemetry without
  leaking passwords) and detached `service` (`server`/`monitor`/`cgi`). Four
  installed-APK browser tests pass (`e2e/tests/app-nut.spec.ts`), exercising a
  real `dummy-ups` driver + `upsd` + `upsmon` + CGI host with live `upsc`
  telemetry (`Virtual UPS`, `OL`, `98%`) rendered in the Overview tab, password
  masking, German/dark and Chinese/light WCAG 2.1 AA accessibility, and
  read-only ACL denials. Stopped and running package preservation cycles
  (`tools/qemu/test-nut-package.sh`, 2× each) keep the running `upsd` PID and
  native/UCI/core hashes intact. All five installed files match source;
  `nuci-app-nut-0.6.0-r1.apk` (SHA-256 `a9402e93ecd8`) entry is 43.9 KiB gzip;
  two frontend and three focused ucode tests pass (455 ucode tests across the
  repository). Physical USB/SNMP UPS hardware, `upscmd` and SSL-enabled NUT
  builds remain untested. Next: ocserv.
