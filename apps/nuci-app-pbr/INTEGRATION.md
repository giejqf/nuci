# nuci-app-pbr: integration notes

Replaces `luci-app-pbr`. Backend: `pbr` 1.2.2-r20 (OpenWrt 25.12.0, nft mode,
procd service, config compat 27).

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
  `pbrv0`/`pbrv1` and a static interface `pbrtest` (`defaultroute 0`, so the
  main default route stays on wan), restores `network` and `pbr` afterwards.
  For `a11y.spec.ts` and `i18n.spec.ts` add the route `network/pbr`.

## Design

- `nuci.pbr` (ACL group `nuci-app-pbr`): `status` (installed, version,
  `enabled` = `pbr.config.enabled`, `boot`, `running`, `mode`, gateways,
  errors and warnings from procd's `main` instance data, selectable
  `interfaces`, platform support), `report` (`/etc/init.d/pbr status`, colours
  removed, bounded to 128 KiB) and `service` (job: start, stop, restart,
  reload, enable, disable; fixed argv, the action only selects one).
  `enable` = `uci set pbr.config.enabled=1 && uci commit pbr && init enable &&
  init start`; `disable` stops, disables and sets `enabled=0` (as LuCI's
  `setInitAction` does).
- `running` is pbr's own test: lock file `/var/run/pbr.lock` plus the
  `pbr_prerouting` chain in `inet fw4`.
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
- The interface list (`interfaces`) re-implements pbr's `is_supported_interface`
  heuristics over `/etc/config/network` (wan-named, uplink, tunnel protocols,
  `supported_interface`); interfaces pbr finds by other means (xray, tor) are
  only offered when listed under supported interfaces.
- Policy order is not editable (pbr applies policies in config order); the
  generic `SectionList` has no move controls.
- pbr must be stopped and started by the init script for a changed
  `uplink_interface` to take full effect; the apply's reload handles it in
  the tested cases.

## For README / AGENTS tables

- App: `nuci-app-pbr`: Network → Policy routing: routes traffic per source,
  destination, port or protocol through a chosen gateway (pbr), with DNS
  policies and service status.
- AGENTS §3.1 app object table: `nuci.pbr` (pbr): `status` (service state,
  gateways, errors and warnings, selectable interfaces, platform support),
  `report` (`/etc/init.d/pbr status` text), `service` (start, stop, restart,
  reload, enable, disable as a job) — backed by procd's service data,
  `/etc/init.d/pbr` and `/etc/config/network`.
- AGENTS §1 / §9: apps table row `nuci-app-pbr` (0.6.0).
