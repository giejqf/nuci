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

Target availability: OpenList 4.2.7-r1 on armsr/armv8, installed size 132 MiB.
A larger lab filesystem is required; the stock lab's writable partition is
86 MiB. `NUCI_IB_ROOTFS_MIB=1024 NUCI_IB_NAME=apps` creates a separate image
without replacing the current lab image.

Verification is tracked in `docs/app-ports.json`. A passing host test alone does
not establish a live service round trip.
