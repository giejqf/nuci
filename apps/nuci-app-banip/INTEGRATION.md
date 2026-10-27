# nuci-app-banip: integration notes

Replaces `luci-app-banip`. Backend: `banip` 1.9.1-r2 (25.12 feed, aarch64
checked with `apk search`/`apk add` on the lab).

## Route and packaging

- Route: `services/banip` (menu group `services`, order 42, icon `ShieldAlert`).
- Backend apk: `banip` (`NUCI_APP_DEPENDS:=+banip`), `PKG_VERSION:=0.6.0`.
- Ships `/etc/init.d/nuci-banip` (procd reload trigger, no daemon). Verified
  on the target: banIP's own `service_triggers` only watch interfaces, so
  without it an apply of `/etc/config/banip` is not picked up. The script also
  enables banIP's init script when `ban_enabled=1` (banIP's `start` refuses to
  run while its rc link is missing).
- banIP holds a lock directory (`/var/run/banIP/banIP.lock`) while it works
  and for about 5 s after state `active`; `reload`, `restart` and `search`
  exit 1 meanwhile. `nuci-banip` therefore retries its reload (every 2 s, up to
  5 min), `nuci.banip status` reports `busy` and the page disables the actions,
  and `set_list` only starts a reload when it is not busy (banIP reads the
  file at its next update otherwise).
- `banip` creates its rc link (`S95banip`) on install, but `ban_enabled`
  defaults to `0`: nothing runs and nothing is downloaded until enabled. The
  lab image needs no change. (Optional, for symmetry with adblock in
  `tools/qemu/files/etc/uci-defaults/99-nuci-lab`: `uci -q set banip.global.ban_enabled='0'`.)

## Services to disable in the lab image

None beyond the default: `banip` is off (`ban_enabled=0`). If it should be
absent from the "boot" set as well: `/etc/init.d/banip disable`.

## `e2e/fixtures/rpcd/nuci-e2e.json`

No change needed. The spec uses root (ACL `*`), `file.exec` of `/usr/sbin/nft`
(already used by `apps3.spec.ts`) and `nuci.banip`.

## `tools/ubus-calls.json` (so `tools/record-ubus.mjs` can refresh the fixture)

```json
["nuci.banip", "status", {}],
["nuci.banip", "feeds", {}],
["nuci.banip", "countries", {}],
["nuci.banip", "lists", {}],
["nuci.banip", "report", {}],
["nuci.banip", "log", {}]
```

## Design

- Uci (`/etc/config/banip`, section `global`) goes through the staged host model:
  enable, feeds (`ban_feed`, countries, regions, ASNs, per-feed direction),
  autodetect/protocols/devices, trigger interfaces, limits, auto allow/block,
  expiry, logging (rates, levels, failed-login patterns). Not exposed: mail
  (needs msmtp), remote log token (`ban_remotelog`/`ban_remotetoken`, a shared
  secret), working directories (`ban_basedir`, `ban_backupdir`, ... : banIP
  deletes and recreates them), `ban_logreadfile`, download tool selection,
  nice/file/core limits, `ban_allowurl`. All stay editable with SSH or LuCI.
- The own allow/block lists are files (`/etc/banip/banip.allowlist`,
  `banip.blocklist`), saved directly by `nuci.banip set_list` (not staged, like
  adblock) and followed by a reload while banIP is active. Unlike adblock the
  file is edited as raw lines, because banIP appends `# added on` / `# uplink
  added on` entries itself and the comments must survive.
- Actions run as detached jobs (`banip`: reload/restart/start/stop,
  `banip-report`: `report gen`, `banip-search`: `search <ip>` and
  `content <set> true|false`). banIP has no suspend/resume.
- Per-set figures (entries, direction, in/out hits) come from the report
  (`/tmp/banIP-report/ban_report.jsn`) that the "Create report" job writes; hits
  are only counted with `ban_nftcount=1`.

## Threat model

- Methods are root-equivalent via ACL group `nuci-app-banip`; narrow by design:
  no method takes a path or a command. `set_list` takes `list` in
  `{allow, block}` and an array of lines; every line is validated server side
  (blank, `#` comment, IPv4/IPv6 with prefix, MAC with optional IP, domain,
  optional trailing comment; no control characters; at most 300 characters,
  3000 lines, 48 KiB). The file is written atomically (tmp + rename).
- `search` takes an IP/CIDR (validated), `content` a set name `[A-Za-z0-9_.]{1,64}`
  plus a boolean; both run `/etc/init.d/banip` through argv (`run-job`), never a
  shell. `run` takes an enum.
- `ban_logterm` values are evaluated by banIP in a shell assignment
  (`eval` in `f_conf`), so the page rejects backslash, quotes, `$` and
  backticks there. This is the one place where a staged uci value could reach
  a shell in banIP itself; writing uci already requires the `nuci-app-banip`
  write ACL (equivalent to root) and the other options are read through
  `config_load` without `eval` of the value.

## Not verified

- Feed downloads (no internet is assumed): only the own lists are exercised
  end to end. The feed catalogue/country parsing is tested against the real
  `/etc/banip/banip.feeds` and `banip.countries` files of 1.9.1.
- Country/ASN sets, large lists (100k+ entries: the report job duration and the
  size of its JSON), email, remote logging, the log monitor banning an address
  after failed logins (`ban_loglimit`/`ban_logterm`), `allowlistonly` (not
  applied in e2e to avoid locking the lab out), BCP38.
- Real device.

## README / AGENTS.md table lines

- README app list: **banIP** (Services → banIP): blocks IP addresses,
  networks, countries and ASNs with banIP nftables sets; own allow/block lists,
  feeds, auto-blocking of failed logins, set report and lookup.
- AGENTS.md ubus table: `nuci.banip` (banip): `status`, `feeds`, `countries`,
  `lists`, `set_list` (own allow/block list, then reload), `report`, `log`,
  `run` (reload/restart/start/stop/report), `search`, `content` (jobs) —
  `/var/run/banIP/banIP.runtime.json`, `/tmp/banIP-report/ban_report.jsn`,
  `/etc/banip/*`, `/etc/init.d/banip`.
- AGENTS.md findings: banIP has no config reload trigger (only interface
  triggers), so `nuci-app-banip` ships a procd service (`nuci-banip`) like
  adblock; banIP writes its autodetected devices/protocols back into uci and
  appends uplink networks to the allowlist itself.
