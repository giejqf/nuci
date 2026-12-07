# BMX7 integration

Independent NuCI frontend for the stock OpenWrt `bmx7`, `bmx7-uci-config` and
`bmx7-json` packages, version `2024.06.11-r2`, on OpenWrt 25.12.0 armsr/armv8.
It imports no LuCI code or RPC object. Native sources:
[OpenWrt routing package](https://github.com/openwrt/routing/tree/openwrt-25.12/bmx7)
and [BMX7 revision 9020896](https://github.com/bmx-routing/bmx7/tree/9020896f89006bc5d3487222eefc7ddea9e8b2bd),
including its CLI help, option metadata and `src/ip.c` rate parser.

The editor stages 30 settings across the named `bmx7.general` section, devices,
IPv6 network announcements and routing policy. General settings include the
node name, automatic /16 address prefix, protocol compatibility, JSON refresh,
transmit intervals, link quality and path selection. Devices include link layer,
link-local prefix, maximum rate, channel and signature policy. Routing is IPv6
only, with table IDs 1–254 and rule preferences 3–32767. Device rates accept
numeric bit/s from 72 to 257698037760: the status formatter displays suffixes,
but the native configuration parser rejects them. Unexposed settings and other
plugin/identity sections are preserved. Done stages locally, Cancel discards the
draft, and Apply uses the host rollback protocol with a ten-second settle window
through the manifest's `connectivityConfigs` declaration (SDK 0.5.0).

A general-settings checkbox manages the native JSON plugin section. Enabling it
initially selects a two-second refresh unless an interval was supplied. Zero
explicitly disables periodic JSON output. Native plugin, address prefix and
routing-policy changes require Restart; supported dynamic settings use the
native config-reload trigger. Service actions are fixed detached commands, with
separate startup registration controls and bounded native logs. No daemon or
routing implementation is replaced.

`nuci.bmx7 status` joins procd state with the native JSON files under the
configured runtime directory. It returns a whitelist of public node, interface,
link, originator and NetJSON node-route fields. Originators are individual files
named by the 56-character public ID, rather than one aggregate file. Files,
rows and strings have explicit bounds; leaf symlinks are refused and stopped
services do not expose stale snapshots. Private identity keys are neither read
nor returned. Live node routes do not enumerate every announced HNA prefix.

Host tests cover native configuration bounds, IPv6 grammar, duplicate devices,
public-field filtering, actual JSON shapes, bounded snapshots, stale/symlink
handling and fixed service arguments. Browser tests use an isolated veth and a
network namespace with a second native BMX7 daemon and private temporary keys.
They exercise authenticated peering, an IPv6 HNA installed into a private kernel
routing table, packet delivery, dynamic hostname reload and bidirectional
announcement/withdrawal. Separate scenarios cover both translations, light/dark
accessibility and a real read-only rpcd account. The fixture restores config,
startup state, namespace, addresses and its scoped firewall allowance.

Outside this editor: IPv4-in-IPv6 tunnels, optional redistribution/topology
plugins, private-key generation/rotation controls, trust-policy administration
and the remaining experimental native tuning options. Those may be configured
outside NuCI and are preserved. Physical wireless meshes and signed-feed
installation have not been exercised.
