# NuCI application ports handover

## Completion status

All **111** entries in the official LuCI application inventory snapshot
([docs/app-ports.json](docs/app-ports.json)) are resolved and verified against
OpenWrt 25.12.0 ARM64 (`armsr/armv8` QEMU lab):

| Inventory status | Count |
| --- | ---: |
| Implemented and target-tested (`implemented-target-tested`) | 104 |
| Core equivalent and target-tested (`core-equivalent-target-tested`) | 4 |
| Blocked (backend absent/retired in OpenWrt 25.12.0) | 3 |
| Pending implementation | 0 |
| Review pending | 0 |
| **Total** | **111** |

- **Blocked (3):** `luci-app-polipo`, `luci-app-shunt`, `luci-app-splash` (upstream backends retired/absent from OpenWrt 25.12.0 feeds).
- **Core equivalents (4):** `luci-app-acl` (`System → Users`, `e2e/tests/users.spec.ts` 4/4), `luci-app-firewall` (`Firewall` pages, `e2e/tests/firewall.spec.ts` 3/3), `luci-app-opkg` and `luci-app-package-manager` (`System → Software` via `apk`, `e2e/tests/system.spec.ts` software test 1/1).
- **Additional NuCI-only app:** `nuci-app-wireguard` (listed in `additionalExistingApps`).

## Final batch of newly ported apps (12 ports)

1. [`nuci-app-udpxy`](apps/nuci-app-udpxy) (`services/udpxy`, `udpxy 2024.03.03~27252936-r1`): APK SHA-256 `f1616dce4ee1ca7620b4c5813dbf19eff639ed2bc9a4b80cf9bd023aeed38afa` (32.9 KiB gzip).
2. [`nuci-app-unbound`](apps/nuci-app-unbound) (`services/unbound`, `unbound-daemon` + `unbound-control 1.26.2-r1`): APK SHA-256 `9cefd1f8adbe92c225568013fcd96a90febd8fa84097c8bc319ff57b76fdb571` (44.4 KiB gzip).
3. [`nuci-app-usteer`](apps/nuci-app-usteer) (`network/usteer`, `usteer 2025.10.04`): APK SHA-256 `a13ed907856faaa9211c367c286e86ff281f72160191a5f352c4c45eb34ad32c` (40.7 KiB gzip).
4. [`nuci-app-ustreamer`](apps/nuci-app-ustreamer) (`services/ustreamer`, `ustreamer 6.52-r1`): APK SHA-256 `389cecb8448f872c2f3f23f4c61392ab195e04533f8912975326d59b72f9c7d4` (41.0 KiB gzip).
5. [`nuci-app-v2raya`](apps/nuci-app-v2raya) (`services/v2raya`, `v2raya 2.2.7.5-r2`): APK SHA-256 `467b35be0e0bffd0ad343e5fe0072f9c3deea6356dc8bbd04d3a098a72743a90` (35.2 KiB gzip).
6. [`nuci-app-vnstat2`](apps/nuci-app-vnstat2) (`status/vnstat2`, `vnstat2 2.13-r1` + `vnstati2 2.13-r1`): APK SHA-256 `d32ef6fb7fd6d60b1607e571a80bb529b510e9fdd80325faf82e1b667fe12c9f` (36.9 KiB gzip).
7. [`nuci-app-watchcat`](apps/nuci-app-watchcat) (`services/watchcat`, `watchcat 1-r25`): APK SHA-256 `adff5804535b63269bdafca25b80f3b373ecada398820d35b174c8dd16378e54` (34.0 KiB gzip).
8. [`nuci-app-weechat`](apps/nuci-app-weechat) (`services/weechat`, `weechat-minimal 4.10.5-r1`): APK SHA-256 `198380788849702e45ff3d0498ea09cfbc863a89be2f05486c0508aa8c5f9340` (38.6 KiB gzip).
9. [`nuci-app-wifihistory`](apps/nuci-app-wifihistory) (`status/wifihistory`, `rpcd-mod-iwinfo` + app-owned `nuci-wifihistory` collector): APK SHA-256 `7f3b8b2ad1a8db2db133a5f9d15b7e89bb58ece8f27d36a19d1ef105d1891449` (31.4 KiB gzip).
10. [`nuci-app-wifischedule`](apps/nuci-app-wifischedule) (`network/wifischedule`, `wifischedule 1.1.0-r0`): APK SHA-256 `b6c3c96d26252e73949125e72bb9eaad5594601f26c14772270a025b952fd39c` (33.5 KiB gzip).
11. [`nuci-app-xfrpc`](apps/nuci-app-xfrpc) (`services/xfrpc`, `xfrpc 5.06.909-r1`): APK SHA-256 `c9e337d9198c05544d3e6cb4a22c5486b1059677b1a5b7ba059f051c2b47fab3` (36.7 KiB gzip).
12. [`nuci-app-xinetd`](apps/nuci-app-xinetd) (`services/xinetd`, `xinetd 2.3.15-r18`): APK SHA-256 `40cb9f5ddbb919b276a22ab9442c6891cace12ef915ed79b1dc127e9810689e2` (35.4 KiB gzip).

## Audited and target-verified pre-existing apps (17 ports)

All 17 previously `implemented-unreviewed` apps were built to current APKs in
`dist/feed/`, verified on OpenWrt 25.12.0 ARM64 with Chromium E2E suites, and
promoted to `implemented-target-tested`:

- `acme` (3/3), `adblock` (1/1), `asu` (1/1 live flash + reboot survival),
  `banip` (6/6), `ddns` (1/1), `frpc` (1/1), `https-dns-proxy` (1/1),
  `minidlna` (1/1), `mwan3` (3/3), `nlbwmon` (1/1), `openvpn` (3/3; upstream
  25.12.0 `kmod-ovpn-backports` dependency issue documented), `pbr` (2/2),
  `sqm` (1/1), `statistics` (2/2), `uhttpd` (3/3), `upnp` (1/1), `wol` (1/1).

## Repo-wide verification results

- `./node_modules/.bin/vitest run`: **120/120 test files, 351/351 tests passed**
- `sh rpcd/test/run.sh`: **all core and app ucode test suites passed**
- `./node_modules/.bin/eslint .`: **passed (0 errors)**
- `sh tools/check-ucode.sh`: **passed**
- `sh tools/check-license.sh`: **passed**
- `node tools/check-i18n.mjs`: **passed**
- `node tools/size.mjs`: **passed (all core chunks and all 106 apps within budget)**
