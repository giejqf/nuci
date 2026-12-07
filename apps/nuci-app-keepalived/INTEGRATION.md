<!-- SPDX-License-Identifier: Apache-2.0 -->

Independent implementation of the official Keepalived application for stock
OpenWrt 25.12. Native keepalived 2.3.3-r2 runs in the foreground under procd;
its generator and SIGHUP reload are retained. No LuCI runtime dependency or
copied implementation is used. References:
[official pages](https://github.com/openwrt/luci/tree/openwrt-25.12/applications/luci-app-keepalived)
and [native generator](https://github.com/openwrt/packages/blob/openwrt-25.12/net/keepalived/files/keepalived.init).

A shared schema defines 14 section types and 113 fields: globals, address/route
definitions and static references, peers and synchronization, interface/script
tracking, scripts, health-check URLs, synchronization groups, VRRP instances,
virtual/real servers. Edits stay in dialogs until Done,
then use host UCI staging and connectivity-aware rollback/apply. Referenced names
must exist, same-type names are unique, and referenced entries cannot be deleted.
Unknown native options remain intact. Presence flags are removed when unchecked;
a literal 0 would still enable them in the native generator. HTTP retries use
nb_get_retry, the spelling the native init reads. Upstream UI retry and virtual
server rise/fall are ignored by that generator and are not advertised as working
controls. Optional keepalived-sync must be installed separately to use sync;
its settings are preserved and the app reports package availability.

Runtime reads native notification files and projects only public fields from
JSON snapshots, bounded to 1 MiB and 128 instances. JSON refresh is a detached
job, signals only the verified procd parent and asks native keepalived for its
JSON signal number. Transition timestamps are fractional epoch seconds. Counters
show the latest requested snapshot; stopped services can retain notification
history. Native JSON instances from alternative files are included after a snapshot,
and alternative configurations are explicitly identified.

Notifications save directly to /etc/keepalived.user. Alternative files, keys and
scripts use basenames beneath /etc/keepalived, its keys and scripts directories.
Private reads and all writes require the write ACL; only notification reads are
available to read-only users. File saves are bounded to 16 KiB (including imports),
reject binary controls, compare the previous content and atomically rename a
private sibling file. Scripts are mode 700; other saved files mode 600. Their
contents are intentionally native configuration or executable scripts. Direct
file edits do not use UCI staging; full paths select them in native settings.

The initial native integration probe elected a VRRP master on an owned veth,
assigned its virtual address, dumped actual native JSON and observed the peer
in an isolated network namespace take over the address when the master stopped.
Original configuration was restored and all owned network/process fixtures removed.

Verified 2026-11-13: seven backend and two frontend tests, strict checks,
repository lint/license/i18n/syntax, build and size pass. Repository tests:
225 frontend and 379 ucode. All six final installed-APK browser cases pass:
real unicast VRRP priority failover/reclaim, retained native parent across SIGHUP,
virtual address ownership, counters and notification hooks, static blackhole
routes, staged cancellation and connectivity settling, boot actions and apply
while stopped. Actual native IPVS weighted scheduling and TCP checks add/remove
and recover an owned backend. A private executable script and alternative file
produce real MASTER/FAULT/MASTER transitions and VIP withdrawal/recovery. File
imports/modes and stale guards, German/dark, Chinese/light accessibility and
real read-only service/UCI/private-file denials pass.

Seven installed payload files match source. The APK entry is 45.3 KiB gzip;
SHA-256: d26155995887ecf2c820d9e804ff32ecc44878758d717ce6602b9dbdbe4e6da5.
The target has no BFD support, so those native options remain unedited. Physical
HA, multicast/IPv6/VMAC, SMTP/AH, SSH synchronization and HTTP/SSL/MISC check
modes are not claimed. IPVS tests verify configuration and health membership,
not external client forwarding or throughput. Reload a running service after
editing its active alternative file; scripts are reread by native checks/hooks.

All four native boot/running package cases preserve PID, boot choice, config,
init, notification hooks, alternative files, private keys/scripts and core
configuration across UI removal/reinstallation. Eight recorded calls cover
six methods. Original configs are restored, native stopped/boot disabled, and
all owned process, namespace, link, VIP, route, IPVS and file fixtures removed.
