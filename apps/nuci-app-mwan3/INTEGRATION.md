# nuci-app-mwan3: integration notes

Replaces `luci-app-mwan3`. Backend: `mwan3` 2.12.0 (25.12 feed, `noarch`; pulls
iptables-nft, ipset, ip, jshn, rpcd-mod-ucode).

## Route and package

- Route `network/mwan3` (menu group `network`, order 85), manifest id `mwan3`, ACL group `nuci-app-mwan3`.
- Makefile: `feed/nuci-app-mwan3/Makefile`, `NUCI_APP_DEPENDS:=+mwan3`, `PKG_VERSION:=0.6.0`.
- Lab image: add `mwan3` to the packages the Image Builder / `tools/qemu/packages.txt`
  install (the spec needs the backend), and disable its service like the other
  backends. `tools/qemu/files/etc/uci-defaults/99-nuci-lab`: add `mwan3` to the
  `for s in https-dns-proxy frpc frps; do` list (the init script is `mwan3`).
  Without that the shipped default config (wan enabled, a rule balancing all
  traffic across wan/wanb) would start with the lab.

## e2e/fixtures/rpcd/nuci-e2e.json

`app-mwan3.spec.ts` needs four more `file exec` paths. Add to
`nuci-e2e.write.file`:

```json
"/sbin/ip": ["exec"],
"/usr/sbin/mwan3": ["exec"],
"/usr/sbin/iptables": ["exec"],
"/etc/init.d/mwan3": ["exec"]
```

(`nft` is already there.) The ifup/ifdown of the second uplink go through
`network.interface.<name>` ubus calls, no exec needed.

## Routes in the shared a11y and i18n specs

Add `network/mwan3` to `ROUTES` in `e2e/tests/a11y.spec.ts` and
`e2e/tests/i18n.spec.ts`.

## Backend facts (verified on 25.12.0 armsr)

- mwan3 2.12.0 builds its marks and chains with `iptables-nft` + `ipset`
  (visible in `nft list ruleset` as `mwan3_policy_*` chains); `ip rule` gets
  `fwmark 0x100/0x3f00 lookup 1`, one table per interface.
- Its own rpcd plugin (`/usr/share/rpcd/ucode/mwan3`, ubus object `mwan3`)
  exists but runs inside rpcd, so `nuci.mwan3` (also an rpcd plugin) must not
  call it (deadlock). `nuci.mwan3 status` reads the tracker's files in
  `/var/run/mwan3track/<iface>/` (the same ones the stock plugin reads) and
  the policies' shares from `iptables -t mangle -w -S` and `ip6tables …`
  (0.1 s; `mwan3 policies` prints the same but took 1.7 s on 25.12.7, which
  blocked rpcd at every poll).
- Section names are semantic: an `interface` section carries the netifd
  interface's name; policy and rule names are limited to 15 characters
  (mwan3 refuses longer ones); members are referenced by name from
  `use_member`. The page uses `SectionList` with `named` (interface sections
  are picked from the network config) and refuses the names mwan3 uses itself.
- Global options in 2.12.0: `mmx_mask`, `logging`, `loglevel`, `source_routing`,
  `rt_table_lookup`. There is no `rtmon_interval` or IPv6 switch in this
  version (IPv6 is skipped automatically when the kernel has none), so the
  Global tab shows exactly those.
- `iptables` multiport takes `80,443` and `1000:2000` (not `1000-2000`); the
  rule form validates that.
- Applying reloads the service (`procd_add_reload_trigger 'mwan3'`:
  stop + start, a few seconds). A stopped service stays stopped.
- A rule without a `family` that has an IPv4-only address logs "invalid ipv6
  address" for the IPv6 pass; the editor offers the family and the e2e sets it.

- Reordering rules: `@nuci/uci` only stages an order change between sections
  that already exist on the router, so moving a rule that was added in the same
  unapplied batch does not persist the new order (apply first, then move). A
  core fix (emit the order when a new section changes position) would remove
  this; `e2e/tests/app-mwan3.spec.ts` works around it.
- "Enable at boot" and "Disable at boot" only change the boot link; neither
  starts nor stops mwan3.

## Threat model

The page takes the names of the network interfaces from `status`, so it does not
need the ACL group's read grant for `network` (that config also holds PPPoE
passwords and tunnel keys). The grant is still there: dropping it is one decision
for all apps.
`nuci.mwan3` has two methods. `status` reads files and runs `iptables`,
`ip6tables` and `logread -e mwan3` with fixed argv. `service` takes an `action` that must
be one of `start|stop|restart|enable|disable` and maps to a fixed command
line run as a detached job (`run-job`); no user string reaches a command.
Interface names and tracking targets used in file names are checked against
`[A-Za-z0-9_]{1,15}` and `[0-9A-Za-z:.-]+` first. Everything else is uci
(ACL `uci: mwan3`, read also `network` for the interface list).

## Not verified

- Real failover under packet loss (the lab's second uplink is a veth pair on the
  same router; the failover path is exercised with `ifdown`/`ifup` of the
  second interface, not with a dead upstream).
- IPv6 (`wan6`) policies: parsed from `ip6tables -S` and unit tested, but the
  QEMU user network has no routed IPv6, so there is no e2e for it.
- Tracking methods other than `ping` (arping, httping, nping, nslookup) and the
  quality checks (latency/loss fields are unit tested only).
- The `mwan3.user` hook script and mwan3's `ipset`-based rules are not exposed
  beyond the `ipset` name field on a rule.

## Risks

- Misconfigured rules can send the router's own traffic into a blackhole
  (`blackhole`/`unreachable` policies, a rule with a broad destination). The
  apply goes through the rollback protocol, so an unconfirmed change reverts.
- The default tracking targets offered for a new interface are public DNS
  servers (the ones mwan3 itself ships); the router pings them while enabled.

## README / AGENTS.md table lines

- App table: `Multi-WAN` (Network → Multi-WAN): "Several internet uplinks with failover and load balancing: mwan3 interfaces, members, policies and rules, live tracking state, start/stop." — `nuci.mwan3`: `status`, `service`.
- AGENTS.md §3.1 app object table: `nuci.mwan3` (mwan3) | `status` (per-interface online/offline state, tracking targets, live policy distribution, recent log), `service` (start/stop/restart/enable/disable, job) | `/var/run/mwan3track`, `iptables -S`, `logread`, `/etc/init.d/mwan3`.
- 0.6 scope: `nuci-app-mwan3` replaces luci-app-mwan3.
