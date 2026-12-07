<!-- SPDX-License-Identifier: Apache-2.0 -->

# ADR-0016: Private configuration for the native Libreswan engine

Status: accepted, 2026-11-13.

OpenWrt 25.12 ships Libreswan 4.12-r4. Its foreground pluto engine and NSS
store work independently of LuCI. The native UCI generator, however, creates
PSK files with mode 0644, including temporary files in /tmp. A disposable local
probe confirms this. Its reload path also initiates changed tunnels regardless
of their add/start mode, and proposal-list expansion can discard choices. The
native shell RPC status implementation uses eval and leaves temporary files.
NuCI will not use that RPC implementation or copy its parser/generator.

The app provides an independently implemented, bounded UCI validator and
configuration renderer. Candidate configuration and secrets live in a private
0700 directory with 0600 files and pass the installed addconn check before use.
An app-owned procd controller runs the unchanged foreground pluto with explicit
private --config and --secretsfile paths. The standard control socket and native
NSS store remain in use; existing /etc/ipsec.d configuration/secret includes are
retained. A target probe verifies private configuration autoload and the normal
control socket. No new VPN engine or key store is introduced.

Applying changed configuration while active validates first, then restarts the
engine. The UI states that active security associations reconnect. While stopped,
apply does not start it. Native auto=add stays passive; auto=start initiates.
Status parses bounded native CLI output without eval and exposes no keys or raw
secret-bearing files. Tunnel actions address only configured connections and run
as detached jobs. Libreswan is declared a connectivity config (ADR-0009), since
its policies and VTI/XFRM routing can affect management reachability.

Installation records/disables the original native boot choice and adopts only a
verified procd-owned native pluto instance. An unrelated manual engine must not be
killed or adopted. Removal stops the controller, restores native boot and transfers
an active engine to the stock service against compatible, preserved UCI settings;
a stopped controller remains stopped. Its controller/ownership/runtime files are
removed; native NSS material, user includes and unrelated configuration remain.
Managed UCI and generated credentials are kept private. Lifecycle tests cover
original native boot/running combinations and actual encrypted local peer traffic.

Compatibility constraint: proposals referenced by IKE contain one cipher, hash
and DH group each; multiple IKE proposals express alternatives. Phase 2 references
one proposal whose algorithm lists can contain alternatives. These forms preserve
meaning when transferred back to the native generator; invalid combinations are
reported instead of silently truncating them. Unknown UCI options remain intact.

The native xfrm VTI/user hooks remain in use. On 25.12, libreswan-nftables
cannot co-install with libreswan: both APKs provide versioned openswan. NuCI
therefore implements bounded NFLOG rules in its own inet table, using validated
native up/down selectors and configured global/tunnel groups. These rules only
log; filtering and forwarding remain governed by the core Firewall UI. The
controller resets logging on start and removes its table on stop/removal.
No stock files or firewall UCI settings are changed. This also avoids the stock
firewall hook reading global options from the wrong configuration path.
