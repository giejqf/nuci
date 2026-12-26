# BCP38 integration

Independent NuCI frontend for OpenWrt's `bcp38 5-r12`, verified on
OpenWrt 25.12.7 armsr/armv8. No LuCI code, RPC object or runtime dependency.
Primary backend contract:
[OpenWrt package and files](https://github.com/openwrt/packages/tree/openwrt-25.12/net/bcp38).

The native backend installs an fw4 script include for `/usr/lib/bcp38/run.sh`.
It uses a separate `ip bcp38` nftables table with input, output and forward
hooks. It filters new IPv4 connections, rejecting blocked destinations and
dropping blocked sources on one device; DHCP is explicitly exempt. Exceptions
win. Established connections are not rechecked. There is no filtering daemon.

The filter starts with every firewall start or reload, whether or not the
`bcp38` init script is enabled. That script only registers the trigger that
reloads the firewall when the settings change. The page therefore has no boot
switch: it warns when the script is disabled, because applied changes would
then have no effect, and offers to enable and run it.

The settings are bound to the first native section: the backend exits after
processing that section, even if later ones exist. Those are preserved and the
page says so. Apply uses the normal host rollback protocol; the manifest
declares `connectivityConfigs: ["bcp38"]` (ADR-0009) to select the ten-second
settle window.

An unset `detect_upstream` means off for the backend. Its interval sets do not
merge: `nft add element` refuses an entry that overlaps an earlier one, and the
script carries on and exits with 0. A wide network listed after a narrow one
inside it is then not filtered. The page reports such lists and removes the
covered entries on request. An explicit exception inside an automatically
exempted network has the same limit, without a consequence.

`nuci.bcp38 status` reads the fixed nftables table as JSON and exposes active
sets, device, hook priority and per-rule counters. Each set is limited to 256
prefixes and the output to 256 KiB, with a truncation flag. Service actions run
fixed argv arrays as jobs: rebuild from the saved configuration (refused while
it is invalid), stop the current filter, and enable/disable the init script.
Stop does not modify the saved enable flag; a later firewall reload restores
the filter.

The application does not extend BCP38 to IPv6, manage netifd routes or firewall
zones, or change established connections. Existing native file settings and
additional sections are preserved.

Host coverage includes IPv4 parsing, overlap handling, signed priority, safe
device names, actual nft JSON (including single-address and detected-subnet
exceptions), output bounds, fixed service commands and invalid arguments.
Browser coverage uses an isolated veth and network namespace to check incoming
and outgoing filtering, explicit exemptions and connected-subnet detection.
A scoped fw4 input allowance makes the incoming test measure BCP38's own drop rule.
Baseline and filtered probes use distinct source addresses so an
established conntrack tuple cannot satisfy a check intended for new connections. The test checks the manifest and waits through the longer apply window,
then restores config, registration state, links, namespace and temporary rule.
Separate scenarios cover both translations, light/dark WCAG checks and a real
read-only rpcd user.

Not exercised: DHCP exemption packets, routed forwarding traffic, priority
interactions with other non-stock firewall packages, physical hardware and
signed-feed installation. The native package's upstream-detection overlap
constraint remains as described above.
