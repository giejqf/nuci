# DCWAPD integration

Independent NuCI implementation for OpenWrt `dcwapd` 1.1.0-r6,
`macremapper` 1.1.0-r2 and `mrmctl` 1.1.0-r1. No LuCI source or runtime dependency.

Primary contracts: [OpenWrt package, init and UCI-provider patches](https://github.com/openwrt/packages/tree/openwrt-25.12/net/dcwapd),
[native daemon](https://github.com/ewsi/dcwapd/tree/v1.1.0), and
[MAC remapper kernel/CLI/parser](https://github.com/ewsi/macremapper/tree/v1.1.0).

Network → DCWAPD covers all 16 native settings: general enable/temp directory,
channel sets, data channels, packet filters and per-MAC filter sets. Native
reference/interface collections are space-separated scalar options, not UCI lists.
IPv6 source addresses/prefixes/ranges use the native bracket syntax. The mandatory
`TFP_Default` profile is retained. Profile names are limited to 23 bytes and profile
references to ten rules, matching the installed kernel structures. Filter inputs,
references, SSID/bridge relationships and native family selection are checked
server-side. Unknown native options/section types are preserved.

The stock init script is not safe for NuCI's apply protocol: it commits all UCI
changes while creating/deleting legacy bridge interfaces and moving wireless
membership. Stop also tears down channels belonging to disabled channel sets.
NuCI therefore supplies a generated `nuci-dcwapd` procd controller that executes
the unchanged `/bin/dcwapd` against bridges already configured through netifd.
The stock start/stop functions are never invoked by app installation, removal,
controls or reload. Adoption captures native boot state, disables the stock
controller and deletes its procd service directly, waiting for its recorded PIDs
to exit before starting the new instance. This prevents the former daemon's
kernel cleanup from wiping a newly started instance's filters. Removal stops the
adapter, restores native boot choice and removes generated controller state; it
never edits or deletes network/wireless configuration. Subsequent native use
resumes the stock init's original behavior.

Bridge preparation is an explicit host-side staging action. It creates netifd
bridge/device and unmanaged interface sections as needed, stages selected Ethernet
port moves and maps known runtime wireless interfaces to their UCI sections.
Unrelated ports stay in place. The plan checks permissions/conflicts before the
first mutation. The optional `nuci-dcwapd-network` ACL permits network/wireless
reads/writes and wireless status. The main app ACL reads/writes only its own
`dcwapd` configuration and status. These other configs load only for network
writers. Changes use the host's review and
rollback apply, and the manifest declares `dcwapd` for the longer connectivity
settle period. Stopping the daemon preserves these reviewed network changes.
Actual radios and SSIDs remain under the core Wireless page.

Native DCWAPD scans all `.tfp` files in its temporary directory. The adapter keeps
a private record of generated profiles so removed profiles no longer get loaded
from stale files. It removes only recorded outputs, rejects unknown filter files,
requires root-owned directories/files, rejects symlinks and writable profile/state
files, and creates its record with mode 0600. A small exec wrapper sets a
private umask before running the unchanged daemon. New directories are 0700.
Existing unrelated files are preserved; choose a dedicated empty directory when
old native output cannot be attributed safely. Test fixture trees use their host
owner UID in place of production root.

`nuci.dcwapd status` exposes process/boot/configuration health, missing bridges,
unexpected filter file names, interface names and bounded native `mrmctl show`
output/counts. Output is capped at 64 KiB with a truncation flag. Service methods
accept a fixed action allowlist and launch fixed adapter argv as detached jobs.
Read-only users cannot write settings, prepare networks or control the daemon.

The ARM lab has no radios. Native prototypes instantiate a real VAP socket on two
isolated virtual bridges, load the default profile into the actual kernel module
and clear it on exit. Browser checks use isolated veth namespaces to test a bridge
prepared through host staging, native profile load, actual UDP destination-MAC
and output-device remapping, filter changes after apply, Stop preserving committed
network configuration, boot controls, translations, accessibility and ACL denial.
The CLI injects the test client's remap entry; physical dual-channel client
discovery/negotiation, wireless reassociation and hardware-radio behavior remain
untested.

Verified 2026-11-11: six ucode and four frontend tests pass. All four final
installed-APK Chromium checks pass in 1.2 minutes. The ordinary read-only role
also denies direct network/wireless reads. All four final-APK boot/run combinations
pass installation/removal through `tools/qemu/test-dcwapd-lifecycle.sh`, with
configuration/native-init hashes preserved and native boot choice restored.
Eight immutable files and the generated controller match source. Native and
adapter boot are disabled; the daemon is stopped and owned test links/namespaces,
profiles and fixtures are removed. Full repository: 200 unit/component and 304
ucode tests. Entry: 30.8 KiB gzip. APK SHA-256:
`eaf88c1f760f3dfd3d9b18cfebcebade560769afea3883e42e45c060eff11501`.
