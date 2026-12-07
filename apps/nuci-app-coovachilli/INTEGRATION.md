# CoovaChilli integration

Independent NuCI UI and RPC methods for OpenWrt 25.12's `coova-chilli` 1.7-r1.
No LuCI code or runtime is used. Primary contracts are the [native package/init](https://github.com/openwrt/packages/tree/openwrt-25.12/net/coova-chilli), [daemon option definitions](https://github.com/coova/coova-chilli/blob/1.7/src/cmdline.ggo), [configuration manual](https://github.com/coova/coova-chilli/blob/1.7/doc/chilli.conf.5.in), and [command socket client](https://github.com/coova/coova-chilli/blob/1.7/src/main-query.c).

The editor exposes 104 settings across general, network/DHCP, portal, RADIUS and
MAC authentication groups. Edits are local until Done; Cancel discards them.
The host stages and applies the `chilli` configuration with the longer connectivity
settle window. Restart after changes to devices, enablement or the instance list;
the native reload updates running instances but does not reconcile their lifecycle.
Authentication services and TUN firewall zones remain explicit operator choices.

Native findings:

- Correct backend keys are `adminpasswd`, `dhcpgateway` and `uamuiport`. The app
  checks its factual option names against the backend definitions.
- The native init handles scalar options but does not emit UCI lists. Domain,
  destination and MAC collections are edited as comma-separated scalar values.
  Editing an existing known list normalizes it on Done.
- The installed daemon has no JSON session output. Passing `-json` returns only
  the DHCP fields. The app parses the bounded ordinary `list` response instead,
  preserving usernames with spaces and omitting original URLs and session IDs.
- Only the selected instance's socket is queried, with a one-second timeout.
  Metadata still shows every instance, so 32 inactive sockets cannot stall rpcd.
- The legacy up/down hooks use iptables. New instances default to narrow NuCI
  hooks that create an owned nft table with input/forward drops on the physical
  guest device at priority -10. This prevents the host IP stack racing or bypassing
  Chilli's raw packet handling. The hooks grant no TUN forwarding or host services;
  configure those in a dedicated firewall zone. Editing a stock instance selects the NuCI hook paths locally; Done stages that
  choice and Cancel discards it. Read-only viewers see the actual stored paths.
  Custom hook paths are preserved.
- Tables use a collision-free hex encoding of the TUN name. Stop/restart cleans
  orphaned owned tables. Uninstall disables instances referencing the NuCI hooks,
  restores their stock hook paths and removes owned guards. Other configurations
  and the global service boot flag are retained. This cleanup is not run on APK
  upgrade. It prevents a running instance being left with missing hook programs.

RPC status exposes process/boot state, configuration validity, bounded client
records and job completion. Service controls and explicit client authorization/
logout use fixed native commands as detached jobs. It does not return generated
configuration, logs, secrets or a general command execution interface. Configuration
validation rejects quote/newline injection into the native init's generated file.

The browser fixture uses a dedicated veth client namespace, DHCP from the native
daemon and a private local HTTP destination. Its veth transmit checksum offload
is disabled so raw Ethernet packets have complete checksums. The temporary host
HTTP input allowance is separate from the app's guest-device guard. Manual
administrator authorization exercises the real native session transition; no
external RADIUS server or public portal is created. Public RADIUS authentication,
accounting integration, IPv6/VLAN hotspots and physical Wi-Fi remain untested.

Rapid removal/reinstallation exposed an asynchronous rpcd reload race, separate
from source descriptor retention. ADR-0012 introduces the shared synchronous
reload helper in rpcd-mod-nuci 0.5.0-r5. Newly built app packages require r5 and
wait for plugin discovery; app reloads continue to preserve session/UCI state.

Verified 2026-11-11: all eight final browser checks pass in 3.1 minutes, including
the four app tests, twelve mixed native/synchronized reloads with SID/saved-UCI
preservation, and all three core apply/rollback regressions. Three actual APK
removal/reinstallation cycles pass. All ten app files and the core reload helper
match installed hashes. Final descriptors: 196; owned interfaces, namespaces,
firewall guards, fixture files and test users are cleaned up. Repository tests:
190 unit/component and 280 ucode; app tests: six ucode and two frontend. Entry:
35.6 KiB gzip. APK SHA-256: `38b3aa03a121212fe5f991da2592d5a20f8e487cf4a80fa9f39a6d3276953e67`.
Core r5 APK SHA-256: `d1419d586c386dc539f71bb66b019342151beae56bdb323edb09700ac64d5831`.
