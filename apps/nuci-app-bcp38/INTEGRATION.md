# BCP38 integration

Independent NuCI frontend for OpenWrt's `bcp38 5-r12`, verified on
OpenWrt 25.12.0 armsr/armv8. No LuCI code, RPC object or runtime dependency.
Primary backend contract:
[OpenWrt package and files](https://github.com/openwrt/packages/tree/openwrt-25.12/net/bcp38).

The native backend installs an fw4 script include for `/usr/lib/bcp38/run.sh`.
It uses a separate `ip bcp38` nftables table with input, output and forward
hooks. It filters new IPv4 connections, rejecting blocked destinations and
dropping blocked sources on one device; DHCP is explicitly exempt. Exceptions
win. Established connections are not rechecked. There is no filtering daemon:
the native init registers a UCI change trigger that reloads the firewall.
The installed script include works with the stock target's fw4; no compatibility
adapter or replacement firewall code is needed.

The editor covers every supported setting: enabled, device, upstream detection,
hook priority, match prefixes and exceptions. It edits the first native section:
the installed backend exits after processing that section, even if later
sections exist. Those are preserved and the page explains the behavior. Done
normalizes IPv4 networks and removes redundant overlaps within each list,
before staging into `host.uci`. Cancel changes nothing. Apply uses the normal
host rollback protocol; the manifest declares `connectivityConfigs: ["bcp38"]`
(SDK 0.5.0, ADR-0009) to select the ten-second settle window. The package
requires the corresponding core and rpcd revisions.

`nuci.bcp38 status` reads the fixed nftables table as JSON and exposes active
sets, device, hook priority and per-rule counters. Each set is limited to 256
prefixes; output over 256 KiB is rejected with a truncation indication. Scalars
and lists are validated before an immediate rebuild. Service actions run fixed
argv arrays as jobs: rebuild from saved configuration, stop the current filter,
and enable/disable the native boot registration. Stop does not modify the saved
enable flag; a later firewall reload can restore the filter.

The backend's interval sets do not enable nftables auto-merge. A target probe
confirmed that inserting a subnet containing an explicit narrower exception
fails with an overlap error. Normalization handles overlaps within manually
configured lists. Do not combine a narrower explicit exception with automatic
exemption of its containing connected subnet; the detection control explains
this remaining backend constraint and the status view shows actual live sets.

The application does not extend BCP38 to IPv6, manage netifd routes or firewall
zones, or change established connections. Existing native file settings and
additional sections are preserved.

Host coverage includes IPv4 canonicalization, overlap handling, signed priority,
safe device names, actual nft JSON (including single-address and detected-subnet
exceptions), output bounds, fixed service commands and invalid arguments.
Browser coverage uses an isolated veth and network namespace to check incoming
and outgoing filtering, explicit exemptions and connected-subnet detection.
A scoped fw4 input allowance makes the incoming test measure BCP38's own drop
rule. Baseline and filtered probes use distinct source addresses so an
established conntrack tuple cannot satisfy a check intended for new connections. The test checks the manifest and waits through the longer apply window,
then restores config, registration state, links, namespace and temporary rule.
Separate scenarios cover both translations, light/dark WCAG checks and a real
read-only rpcd user.

Not exercised: DHCP exemption packets, routed forwarding traffic, priority
interactions with other non-stock firewall packages, physical hardware and
signed-feed installation. The native package's upstream-detection overlap
constraint remains as described above.
