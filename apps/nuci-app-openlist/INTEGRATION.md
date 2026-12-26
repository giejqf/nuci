# OpenList and the AList compatibility package

OpenWrt 25.12 replaced `alist` with `openlist`. The backend declares
`PROVIDES:=alist` and migrates `/etc/alist` and `/etc/config/alist` to OpenList.
The stable LuCI tree retains only a translation under `luci-app-alist`.
`nuci-app-alist` therefore installs `nuci-app-openlist`; there is one interface
and one service configuration, rather than two competing configuration writers.

References checked on 2026-11-10:

- [Backend migration](https://github.com/openwrt/packages/commit/b13bdcbac6c06fc4ca3b221fe5d0c991cf8f006a)
- [Package and provider](https://github.com/openwrt/packages/blob/openwrt-25.12/net/openlist/Makefile)
- [UCI options](https://github.com/openwrt/packages/blob/openwrt-25.12/net/openlist/files/openlist.config)
- [Init behavior and generated JSON](https://github.com/openwrt/packages/blob/openwrt-25.12/net/openlist/files/openlist.init)

The NuCI implementation is independent. It edits the service's UCI options
through the host's staging and apply flow. Storage providers, accounts and files
remain in OpenList's own web interface. The navigation link uses the committed
listener ports. The log method returns at most the last 64 KiB of the fixed
runtime log and never reads the generated JSON, which contains secrets.

## Findings on 25.12.7 (OpenList 4.2.7-r2, armsr/armv8)

- **No administrator after the first start.** The init script runs
  `openlist admin set password` for a new SQLite database, but 4.2.7 does not
  create the account any more ("failed get admin user: record not found", hidden
  by the script). The first visitor of the web interface creates it
  (`/api/public/init/setup`). `nuci.openlist setup` asks
  `/api/public/init_status` over a local connection, and the page warns until an
  account exists.
- **The stock reload changes nothing for a running OpenList**: it writes
  `/etc/openlist/config.json`, but the command line stays the same, so procd
  keeps the process. The `nuci-openlist` procd service restarts a running
  OpenList after an apply; a stopped one stays stopped.
- `start` does nothing while `openlist.config.enabled` is `0`; the page blocks
  Start then and says why.
- `site_url` may be a path (`/files`). The API answers with and without it.
- With `listen_force_https` only pages are redirected, not the API.
- Stopping removes `/var/run/openlist` with the log.

Installed size 132 MiB: a larger lab filesystem is required.
`NUCI_IB_ROOTFS_MIB=1024 NUCI_IB_NAME=apps` creates a separate image without
replacing the current lab image.

Verification is tracked in `docs/app-ports.json`. A passing host test alone does
not establish a live service round trip.
