# nuci-app-pbr: integration notes

Replaces `luci-app-pbr`. Backend: `pbr` 1.2.4-r4 (OpenWrt 25.12.7, nft mode,
procd service). The package needs 1.2.4 or later: that release moved the
service data from the `main` instance to the service itself.

- **Route:** `network/pbr` (menu group `network`, order 90, icon `Route`).
- **Backend apk:** `pbr` (its hard dependencies, `ip-full`, `jshn`,
  `jsonfilter`, `kmod-nft-core`, `kmod-nft-nat`, `nftables-json`, `resolveip`,
  come with it; `NUCI_APP_DEPENDS:=+pbr` only). `dnsmasq-full` is NOT a hard
  dependency: pbr only needs it for domain names in policies (resolver set
  `dnsmasq.nftset`); stock `dnsmasq` has `no-nftset`. The page warns when the
  resolver set is `dnsmasq.nftset` and the installed dnsmasq lacks nftset.
- **Lab image:** add `pbr` to the Image Builder package list
  (`tools/imagebuilder/build.sh`) and `tools/qemu/packages.txt`; disable the
  service in `tools/qemu/files/etc/uci-defaults/99-nuci-lab`:
  `[ ! -x /etc/init.d/pbr ] || /etc/init.d/pbr disable`. Init script name:
  `pbr`. pbr installs enabled-at-boot symlink but `pbr.config.enabled='0'`, so
  it does nothing until switched on; the e2e spec switches it on and off again.
- **e2e fixture** (`e2e/fixtures/rpcd/nuci-e2e.json`, under `write.file`, next
  to `/usr/sbin/nft`): the spec runs `ip` through `file.exec`, which needs
  ```json
  "/sbin/ip": [
  	"exec"
  ],
  ```
  (`/usr/sbin/nft` is already there). Not committed from this branch (shared
  file); the spec fails with `file.exec: ubus error 6` without it.
- **e2e:** `e2e/tests/app-pbr.spec.ts` (needs no internet). Creates a veth
  `pbrv0`/`pbrv1` and a static interface `pbrtest` (`metric 100`, so the
  main default route stays on wan), restores `network` and `pbr` afterwards.
  For `a11y.spec.ts` and `i18n.spec.ts` add the route `network/pbr`.

## Design

- `nuci.pbr` (ACL group `nuci-app-pbr`): `status` (installed, version,
  `enabled` = `pbr.config.enabled`, `boot`, `running`, gateways, errors and
  warnings from procd's service data, selectable `interfaces`, platform
  support), `report` (`/etc/init.d/pbr status -d`, colours removed, bounded to
  128 KiB; it takes seconds, so it runs as the job `pbr-report`: `refresh`
  starts it, later calls return `running` or the text) and `service` (job:
  start, stop, restart, reload, enable, disable; fixed argv, the action only
  selects one).
- pbr ships with a boot link and `pbr.config.enabled=0`, which makes it refuse
  to start. *Start* turns `enabled` on; when it does, it removes the boot link,
  so the service starts at boot only after *Enable at boot*. `disable` only
  removes the link.
- `running` is pbr's own test: lock file `/var/run/pbr.lock` plus the
  `pbr_prerouting` chain in `inet fw4`.
- pbr 1.2.4 reads a gateway from netifd's active routes only: an interface with
  `defaultroute 0` has none, and with strict enforcement the traffic sent to it
  is dropped (`unreachable default`). The page's text for
  `warningInterfaceRoutingUnknownGateway4` says so and names the fix (default
  gateway on, higher metric).
- Settings, policies (`policy`) and DNS policies (`dns_policy`, new in 1.2.x)
  are staged uci edits in the host and applied with the rollback protocol; the
  apply reloads the running service through pbr's own `config.change` trigger.
- Not exposed on purpose: the `include` sections (custom user files that pbr
  runs as root on start). The existing ones are left alone; adding scripts
  that run as root is out of scope for a routing page.

## Threat model

`nuci.pbr` takes one enum-like string (`action`), checked against a fixed table
of command lines; nothing user-supplied reaches a command line. Users with the
`nuci-app-pbr` write ACL can change the `pbr` uci config, including `include`
sections (a script path pbr runs as root): that is the same trust as the
config write ACL of pbr itself; grant the group only to administrators.
Policy values are validated in the UI and again by pbr's procd validators;
invalid ones surface as errors in the status messages.

## Not verified / risks

- Only IPv4 and the nft backend were exercised. IPv6 routing, the
  `dnsmasq.nftset` resolver set with `dnsmasq-full` (domain-name policies),
  AdGuardHome, tor/xray targets, WireGuard/OpenVPN tunnel targets and
  per-interface DSCP tags are not tested end to end (DSCP fields write the
  documented `<interface>_dscp` options only).
- A running service publishes the interfaces it supports. While it is stopped,
  the list follows pbr's `is_supported_interface` rules over `/etc/config/network` (wan-named, uplink, tunnel protocols,
  `supported_interface`); interfaces pbr finds by other means (xray, tor) are
  only offered when listed under supported interfaces.
- pbr must be stopped and started by the init script for a changed
  `uplink_interface` to take full effect; the apply's reload handles it in
  the tested cases.

## For README / AGENTS tables

- App: `nuci-app-pbr`: Network → Policy routing: routes traffic per source,
  destination, port or protocol through a chosen gateway (pbr), with DNS
  policies and service status.
- AGENTS §3.1 app object table: `nuci.pbr` (pbr): `status` (service state,
  gateways, errors and warnings, selectable interfaces, platform support),
  `report` (`/etc/init.d/pbr status -d` text, a job), `service` (start, stop, restart,
  reload, enable, disable as a job) — backed by procd's service data,
  `/etc/init.d/pbr` and `/etc/config/network`.
- AGENTS §1 / §9: apps table row `nuci-app-pbr` (0.6.0).
