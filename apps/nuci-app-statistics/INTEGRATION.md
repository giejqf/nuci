# nuci-app-statistics: integration notes

Replaces `luci-app-statistics`. Backend: `collectd` + `collectd-mod-*`, data stored by
`collectd-mod-rrdtool` and read with the `rrdtool` CLI (`rrdtool1`). Version 0.6.0.

## Findings (verified on armsr/armv8 with 25.12.7, collectd 5.12.3-r1)

- **No `luci_statistics` config and no LuCI generator are needed.** Since 25.12 the
  `collectd` package ships its own uci config `/etc/config/collectd` and an init
  script that renders `/tmp/collectd.conf` from it: a `globals` section
  (`Hostname`, `Interval`, `ReadThreads`, ...) and one `config plugin '<name>'`
  per plugin (`enable '1'`, options named like collectd's own directives).
  Each `collectd-mod-<x>` ships `/usr/share/collectd/plugin/<x>.json`, which lists
  the uci option names the init script turns into `<Plugin x>` blocks. The page edits
  this config through the host uci model; an apply fires collectd's procd reload trigger
  (a restart) only while collectd runs, so a stopped collectd is started from the page.
- `luci-app-statistics` itself depends on `luci-base`, so it is not usable here.
- **`DataDir` must be set** in the `rrdtool` plugin section. Without it collectd writes
  relative to its BaseDir and logs `rrd_update_r failed ... No such file or directory`.
  The page writes `DataDir /tmp/rrd` when the storage toggle is turned on.
- `rrdtool1` is rrdtool **1.0.50** (OpenWrt's package). `series` reads the data source names of
  each file with `rrdtool fetch FILE AVERAGE -s -1` and all values with one
  `rrdtool xport -s -N -m POINTS DEF:... XPORT:...`; a colon in a file name is written `\:`.
  Where 1.0.50 averages, its first row holds a stray single sample; `series` drops that row.
- Files: `<DataDir>/<Hostname>/<plugin>[-<instance>]/<type>[-<type instance>].rrd`.
- A file named in `globals.alt_config_file` (default `/etc/collectd.conf`) replaces the
  uci settings when it exists. The page says so.
- rpcd answers nobody else while `series` runs, so rrdtool averages the rows itself: a month of
  8900 rows per file takes 0.3 s for a chart (10 s when ucode read the rows).
- With the default retention (1200 rows x 5 timespans) every data set is ~150 KB in RAM
  (tmpfs). 11 files (cpu, ping) measured 1.6 MB. Documented in the page help.

## Route and packages

- Route: `status/statistics` (menu group `status`, order 70), ACL group `nuci-app-statistics`.
- Package `nuci-app-statistics` 0.6.0-r1, depends on `collectd collectd-mod-rrdtool rrdtool1
  collectd-mod-cpu collectd-mod-memory collectd-mod-load collectd-mod-interface collectd-mod-df`.
  `collectd-mod-ping` (pulls `liboping`) and `collectd-mod-thermal` are optional: the page
  tells the user when they are missing and greys out their toggles.

## Lab image / Image Builder

- Packages to add to the lab image (and to `feed/nuci/Makefile` DEPENDS if the meta package lists apps):
  `nuci-app-statistics collectd-mod-ping collectd-mod-thermal` (the rest is pulled in).
- Init script to disable in `tools/qemu/files/etc/uci-defaults/99-nuci-lab`: add `collectd` to
  `for s in https-dns-proxy frpc frps; do` (`collectd`'s postinst enables and starts it).
  The e2e leaves it stopped and disabled.

## Shared files that need changes (not committed here)

`e2e/fixtures/rpcd/nuci-e2e.json` (the spec runs `/etc/init.d/collectd`, `rrdtool` and reads
`/tmp/collectd.conf` as root):

```json
"read":  { "file": { "/tmp/collectd.conf": ["read"] } }          // next to "uci": ["frps"]
"write": { "file": { "/etc/init.d/collectd": ["exec"], "/usr/bin/rrdtool": ["exec"] } }  // next to the other exec entries
```

`tools/ubus-calls.json` (to record the contract fixture again):

```json
["nuci.statistics", "status", {}],
["nuci.statistics", "sources", {}],
["nuci.statistics", "series", { "plugin": "interface", "instance": "br-lan", "type": "if_octets", "since": 600, "points": 60 }]
```

`e2e/tests/a11y.spec.ts` / `i18n.spec.ts` ROUTES: add `'status/statistics'`. The page has no data
in those specs, so `app-statistics.spec.ts` also runs axe (light and dark) and the `de`/`zh-CN`
raw-key check with graphs on screen.

README / AGENTS tables:

- Statistics (Status): collectd graphs (CPU, memory, load, traffic, ping, disk, temperature) and its settings through the `collectd` uci config; ubus `nuci.statistics` (`status`, `sources`, `series`, `service`).
- AGENTS §3.1 app table row: `nuci.statistics` (statistics) | `status` (collectd state, installed plugins, data size, log), `sources` (stored data sets), `series {plugin, instance, type?, since?, points?}` (RRD values on one time axis), `service` (job) | `rrdtool fetch`/`xport` over the data directory, `/etc/init.d/collectd`.
- AGENTS §3.2 / known findings: collectd's uci config replaces luci_statistics; `DataDir` is mandatory; the Interval of existing RRD files is fixed (changing it needs the data removed).

## Threat model

- `series` takes `plugin`, `instance`, `type` from the browser. Each must match a strict
  pattern **and** equal a name found by reading the data directory; the path is built from
  the directory listing, never from the argument. `rrdtool` is run with an argv array (no
  shell), fixed subcommands (`fetch`, `xport`), `AVERAGE`, and integer `-m`/`-s` values (60 s ...
  1 year, 10 ... 720 points). At most 32 files per call. Quotes, `..`, `/` and leading dots in names are refused.
- The data directory comes from uci (`collectd.rrdtool.DataDir`): it must be an absolute path
  without `..` or characters outside `[A-Za-z0-9_./-]`, else it is ignored.
- `service` runs fixed command lines (start/stop/restart/enable/disable) as a detached job.
- **The write ACL on the uci config `collectd` is privileged.** collectd's config can also
  describe `exec` plugin commands (`config exec_input`, run as the given non-root user) and
  `write_http`/`network` destinations, so a limited user holding `nuci-app-statistics` write can
  make the router run commands as `nobody` and send measurements elsewhere. Treat the group like
  the other service groups: grant it to administrators only. The page itself never writes those sections and
  rejects quotes, backslashes and control characters in the values it does write (the init
  script prints values inside double quotes without escaping).
- Reading needs only the `status`, `sources` and `series` methods and the uci config; no secrets
  are stored (the network plugin's passwords are not exposed by the page).

## Verified

- `pnpm lint`, `pnpm check`, `pnpm build`, `pnpm size` (47.0 KB gz of 60), ucode host tests (12), vitest (8).
  `pnpm test` showed one unrelated `@nuci/ui` SectionList timeout while an SDK build loaded the host; it passes alone.
- e2e on the armsr/armv8 lab (`tests/app-statistics.spec.ts`, 2 tests): settings round trip with the rollback apply,
  generated `/tmp/collectd.conf`, collectd started from the page, real CPU / memory / load / traffic / ping / disk
  data points drawn, axe (light and dark) with graphs on screen, `de`/`zh-CN` without raw keys, server-side
  refusals, stop from the page. Also `a11y.spec.ts` and `i18n.spec.ts` narrowed to `status/statistics`: 5 passed.
- SDK build (x86-64 SDK in docker): `nuci-app-statistics-0.6.0-r1.apk` with manifest, ACL, plugin, lib and
  `index.js`; depends as listed above. (Built from a reduced source tree with only the core feed packages
  plus this app, because the full feed build took over an hour on the loaded host.)

## Not verified / limitations

- **Thermal** on real hardware: the QEMU lab has no thermal zones. The graph code is exercised with an
  RRD created by `rrdtool create` in collectd's naming (`thermal-<zone>/temperature.rrd`); the
  thermal plugin's real file naming (zone name as instance, type `temperature`) is taken from
  collectd's source, not from a device.
- Ranges stop at 24 h: `LineChart` labels its x axis with the time of day only, so a week or a
  month would be ambiguous. An `xFormat`/date option in `packages/ui` LineChart would allow
  `RANGES` to grow (the RRD archives already hold up to a year).
- `network` (collectd server/client), `iwinfo`, `processes`, `conntrack` and the other plugins are not
  configurable here; they can still be set in `/etc/config/collectd` and their data shows up in
  `sources`, but only the seven plugin kinds above get graphs.
- Changing `Interval`/`StepSize` after RRDs exist makes collectd refuse the old files (help text says
  to remove the data directory); the page does not offer a "delete data" button.
- Read-only sessions: fields lock through the host uci model and the service buttons are hidden;
  not exercised with a limited rpcd user in e2e.
- Hostname changes: the data folder is named after collectd's `Hostname`; after renaming the router
  the old folder stays and `series` reads the folder of the current name (else the first).
