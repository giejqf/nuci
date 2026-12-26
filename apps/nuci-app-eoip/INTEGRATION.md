<!-- SPDX-License-Identifier: Apache-2.0 -->

This independent EoIP app uses OpenWrt's native `eoip` 0.5-r2 and its six UCI
fields: enabled, numeric interface suffix, tunnel ID, destination, dynamic peer
learning and VLAN list. The actual daemon accepts IPv4 only. IDs are restricted
to 1–65535 to fit the 16-bit wire field, despite the native parser accepting
65536 and truncating it. Enabled interface names and IDs must be unique. Linux
interface names must fit 15 characters, including VLAN suffixes. Configuration
is bounded to 16 tunnels, 32 VLANs per tunnel and 64 VLANs overall.

EoIP offers no authentication or encryption. Dynamic mode changes the peer
address to a received packet's source. The native static receive path also does
not authenticate senders. Use trusted links or an authenticated encrypted
transport. The app does not add firewall allowances or change bridges/routes.
Configure device membership through the core Network pages as needed.

A tunnel through a zone with masquerading sends nothing by default: fw4's
"Prevent NAT leakage" rule drops packets without a valid connection state, and
that includes the daemon's GRE packets (`send() err: Operation not permitted`
in the log). Turn on "Allow invalid
packets" (`masq_allow_invalid`) for that zone in Firewall → Zones. The page shows
this advice when it finds the message in the log; it does not change the firewall.

The native init creates an interpolated after-start shell script and can delete
duplicate UCI entries. Its daemon always forks, leaving the original procd
instance stopped while the child still runs. The app instead generates a private
INI file under `/tmp/nuci-eoip`, leaving native generated configuration intact.
An app-owned procd supervisor tracks the daemon by its exact executable/config
argv, PID and kernel start time. It terminates only that process, never calls the
native killall stop path, and recovers an owned orphan after a supervisor crash.
Foreign existing TAP names are refused. VLAN creation uses validated literal
`ip` argv. Closing the owned daemon's TAP descriptors removes its devices and
VLAN children. The daemon's own packet handling is unchanged.

Installation detects the native forked child independently of procd, records
and disables native boot, stops that exact child and adopts the prior running
state. Removal stops the app, restores the native boot choice and does not start
the native daemon. A valid apply restarts running tunnels; stopped tunnels stay
stopped. Zero enabled tunnels stop the last daemon. Invalid configurations do
not invoke the native generator or delete saved entries.

The frontend uses host UCI staging and rollback-aware apply. The manifest declares
`eoip` as a connectivity configuration; the installed-APK browser test verifies
the longer connectivity settle window before confirmation. Read-only users
can inspect settings, bounded native logs and selected sysfs packet/byte counters.
Service actions use fixed detached jobs. Status distinguishes the supervisor
from its verified daemon and does not return arbitrary process argv. The native
TUN/TAP dependency comes from the backend; `ip` provides VLAN creation.
802.1Q support is built into the target kernel, with no separate kmod-8021q package.

Verified with the installed SDK APK on ARM QEMU. Four Chromium tests pass:
host-staged settings, real loopback Ethernet/GRE traffic, an actual packet capture
with the expected little-endian tunnel ID, VLAN replacement and dynamic mode,
PID replacement, supervisor SIGKILL recovery, multiple tunnels, last-tunnel
removal, boot controls and diagnostics. A separately launched native EOIP
process survives app reload/stop. German/Chinese catalogs, light/dark
accessibility and a real read-only user's denied UCI/service writes pass.
A native loopback probe also created TAP/VLAN devices and sent/received frames. Seven ucode tests cover
field/wire/name bounds, duplicate rejection without UCI mutation, private/empty
INI generation, exact PID/start-time ownership, foreign device collisions,
fixed VLAN argv, bounded/sanitized counters and service/diagnostic methods.
Two frontend tests cover field bounds and conflict detection.


All four former boot/running combinations pass APK adoption/removal with
byte-identical EOIP/network/firewall/uhttpd configuration, native generated INI,
native init and private fixture, restored native boot choices and removed app
controller. Repeat with `tools/qemu/test-eoip-lifecycle.sh`. All eight immutable
files plus the generated controller match source. Original UCI/native generated
configuration is restored, both controllers are stopped/boot disabled, and
owned test processes, TAP/VLAN devices and packet captures are removed.

APK SHA-256:
`61adf6fe66aaffa0770c06365fa95271f459c2cb7b49b1ad508ef1f62f2212e0`.
Entry: 27.6 KiB gzip. Full repository tests: 214 frontend and 346 ucode.
Strict types, lint, formatting, licenses, translations, syntax and sizes pass.
Physical MikroTik interoperability, WAN MTU/fragmentation, bridge integration
and backend binary replacement while running remain untested. All packet
fixtures stay on guest loopback.
