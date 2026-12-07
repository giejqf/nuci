# DAWN integration

Independent NuCI page for OpenWrt 25.12, using the native `dawn` daemon and init
script. No LuCI source is copied and no LuCI runtime is required.

Primary contracts: [OpenWrt package](https://github.com/openwrt/packages/tree/openwrt-25.12/net/dawn),
[DAWN configuration](https://github.com/berlin-open-wireless-lab/DAWN/blob/fbe90b8bcb3e1bcc2df5e8dcc4069d4c1f514c7c/CONFIGURE.md),
[UCI reader](https://github.com/berlin-open-wireless-lab/DAWN/blob/fbe90b8bcb3e1bcc2df5e8dcc4069d4c1f514c7c/src/utils/dawn_uci.c),
[native ubus reports](https://github.com/berlin-open-wireless-lab/DAWN/blob/fbe90b8bcb3e1bcc2df5e8dcc4069d4c1f514c7c/src/utils/ubus.c),
and [peer message handling](https://github.com/berlin-open-wireless-lab/DAWN/blob/fbe90b8bcb3e1bcc2df5e8dcc4069d4c1f514c7c/src/utils/msghandler.c).

Network → DAWN has 74 controls: logging; UDP broadcast/multicast and TCP peer
transport; optional encryption; hostapd socket directory and managed SSIDs;
nine timers; global steering behavior and neighbor reports; and separate
2.4/5 GHz scores. Fields use the host staging/apply protocol. Unknown settings,
other sections and unused `bandwidth`/`collision_domain` options are preserved.
Deprecated band score fields remain editable and labelled as deprecated.
An absent supported section can be staged explicitly. The service uses the first
local/network/hostapd/times section and the named global/802_11g/802_11a metrics.

Native behavior in the tested revision:

- Reload updates metrics, timers and the socket directory and distributes the
  metrics/timers to peers. Network, encryption, log level and managed SSID changes
  need an explicit Restart after applying; the page explains this.
- Network modes are 0 = UDP broadcast, 1 = UDP multicast, 2 = TCP with mDNS,
  3 = TCP without mDNS. The native configuration comment mislabels mode 1.
- Although comments call the key and IV unused, the executable uses them with
  symmetric encryption. The page validates 16-byte values and uses password fields.
- The packaged beacon duration is 0; this native revision recommends 150 TU
  because some clients refuse zero-length measurements. The page shows the warning
  without changing existing settings automatically.
- Neighbors can be a space-separated scalar or a true UCI list; native SSID
  restrictions require a true list. Both forms are retained through their controls.
- Manual Stop removes the native procd reload trigger. Applying config while
  stopped therefore does not implicitly start the service.

`nuci.dawn status` returns only service/boot/job metadata and flattened native
`get_network`/`get_hearing_map` reports. APs are limited to 256 and associated
clients/probe rows to 2,048 each, with a truncation flag. MACs are normalized,
negative RSSI/scores encoded as unsigned 32-bit numbers are decoded, and strings
are bounded. Native commands, credentials, signatures, raw configuration, neighbor
report bytes and logs are omitted. DAWN is a separate daemon, so these ubus calls
do not call back into rpcd. Controls use fixed init-script argv in detached jobs;
configuration and actions are validated server-side. Read-only ACLs permit reports
and configuration reads but deny UCI writes and controls.

The ARM lab has no radios. Its peer fixture speaks the real unencrypted DAWN TCP
protocol over loopback (four-byte total frame length, JSON envelope with a JSON
string payload and a trailing NUL). Native DAWN ingests AP/client and probe
announcements; the UI displays its real reports, and an applied band score change
is checked in the daemon's calculated score. Report expiry is checked after the
peer stops. This tests the protocol without claiming a physical wireless link.

Physical radios/client steering, mDNS discovery, multicast/broadcast, encrypted
peer sessions and interoperability with another hardware AP remain untested.

Verified 2026-11-11: six backend tests, two frontend tests and four final
installed-APK Chromium checks pass (50.6 s). All six immutable payload files match
source. The native service is stopped with boot start disabled and configuration
values restored. Full repository: 194 unit/component and 292 ucode tests pass.
Entry: 37.5 KiB gzip. APK SHA-256:
`2a300e8e9f8e6a4d254df4ecdf6667f249217dfab7ada87815dcd64501bfd570`.
