# Babeld integration

This is an independent NuCI frontend for OpenWrt's `babeld` package. It does
not use LuCI, a LuCI RPC object, its JavaScript, or a CGI handler.

The target contract was checked on OpenWrt 25.12.0 armsr/armv8 with
`babeld 1.13.1-r3` (`babeld-1.13.1-ubus-mod`). Primary references:

- [OpenWrt's package and init](https://github.com/openwrt/routing/tree/openwrt-25.12/babeld)
- [The versioned Babeld manual](https://github.com/jech/babeld/blob/babeld-1.13.1/babeld.man)
- [The versioned Linux netlink implementation](https://github.com/jech/babeld/blob/babeld-1.13.1/kernel_netlink.c)

The global, interface/default and filter dialogs keep local drafts. Only Done
stages changes into `host.uci`. Cancelling has no effect; Apply uses the host's
rollback and connectivity-probe protocol. Babeld joins the existing ten-second
settle set (ADR-0002). Its package requires `nuci-base >= 0.5.0-r2`,
which includes that change. Existing options outside the editor remain intact.
Authentication key material and other file-only configuration stay in external
configuration files; an interface can reference their key ID.

The native init translates underscores to hyphens, resolves logical network
names for interfaces, and appends filters in UCI order. Filter ordering controls
first-match precedence; move controls stage the entire section order. The
additional file defaults to `/etc/babeld.conf`; the actual dynamic-directory
default is `/tmp/babeld.d/`, despite a different directory in a stock comment.
The stock configuration enables no interface, so the daemon exits until one is
provided here or externally.

Two verified backend constraints affect editing:

- A disabled interface uses `ignore=true`. Enabling removes `ignore`: the native
  init emits `interface DEVICE ignore false` if it is set to false, which the
  daemon rejects. The app's start/restart preflight also rejects that form.
- This Babeld Linux backend assigns table IDs to an 8-bit `rtm_table` field,
  without a wide `RTA_TABLE` attribute. A real export-table 16113 test installed
  routes into table 241. The editor and server therefore constrain table IDs
  to 1–255, including install-filter table actions and import lists.

`nuci.babeld` exposes status, fixed service actions as detached jobs, and the
last 60 Babeld log lines (at most 32 KiB). It calls the native daemon's
`get_info`, `get_neighbours`, `get_routes` and `get_xroutes` methods. These are
hosted in Babeld, separately from rpcd, so they do not cause recursive rpcd
calls. This target has no `get_interfaces` method. No native mutating Babeld
methods are granted to a browser session. Each normalized status table is
limited to 256 rows and strings to 128 characters. The status view labels
installation flags as daemon reports; actual kernel routes can also depend on
link addressing and kernel support.

Host tests cover literal addresses, filter grammar and context, field bounds,
table truncation prevention, the ignore issue, target response parsing, output
limits, stopped-daemon behavior and fixed service commands. Browser coverage
uses two Babeld processes connected through a veth and a dedicated network
namespace. The host process installs learned routes into otherwise unused table
241, with no policy rule directing LAN/WAN traffic there. A scoped input rule
admits traffic only from the disposable veth. Cleanup stops both processes,
removes the rule and namespace, and restores configuration and boot state.

The browser scenario creates settings through the UI, observes a real neighbor
and a kernel route, changes first-match filter ordering to withdraw and restore
the route, and exercises boot controls and bounded logs. Separate scenarios
cover German/Chinese, light/dark accessibility and a real read-only rpcd user.

Not exercised: wireless/tunnel metric tuning, HMAC authentication, source-specific
IPv6 routing, external configuration providers, physical routers, and signed-feed
installation. The editor does not manage external key material or start a local
read/write control socket.
