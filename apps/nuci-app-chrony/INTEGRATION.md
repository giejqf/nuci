# Chrony integration

Independent frontend for OpenWrt `chrony 4.8-r3` (or its `chrony-nts` provider),
verified on OpenWrt 25.12.7 armsr/armv8. No LuCI runtime, code or RPC object.
Primary contracts: [OpenWrt package and init files](https://github.com/openwrt/packages/tree/openwrt-25.12/net/chrony),
[Chrony 4.8 configuration](https://chrony-project.org/doc/4.8/chrony.conf.html)
and [chronyc reports](https://chrony-project.org/doc/4.8/chronyc.html).

The editor stages 53 settings across ten native section types: server, pool,
peer, DHCP sources, client access, clock stepping, NTS certificates, time
smoothing, clock precision and logging. Fields follow the native UCI generator,
with native numeric bounds, paired clock arguments and literal host/path/interface
validation. Unknown settings and the external `/etc/chrony/chrony.conf` are
preserved. Symmetric peers omit initial bursts and NTS, which the daemon does
not support in peer mode. NTS sources require the installed NTS-enabled variant;
the app detects that capability from the native version output.

Two target generator constraints are explicit. `maxsources` is emitted only
when the pool section is literally named `pool`. When a pool with another section
name has a limit, the page says that it has no effect and offers to rename the
section, preserving unknown options. Other pools use the daemon's own limit. The target's systemclock
`leapsecmode` option emits the invalid `clockleapsecmode` directive, confirmed
with `chronyd -p`. This editor exposes clock precision and preserves other
options; configure additional working clock directives in the native base file.
It does not pretend the broken option works or replace the native generator.

The native service has no UCI reload trigger. `nuci-chrony` supplies only a
procd trigger and restarts the native service after Apply if it was running.
Applying a stopped service does not start it. Immediate start/restart controls
refuse while the built-in `sysntpd` daemon runs. An explicit button stops that
other daemon without changing its startup registration. Chrony's own boot
controls are separate; the built-in service's startup configuration remains
under System settings. Other non-stock time daemons are not detected.

`nuci.chrony status` joins procd with tracking, source, source-statistics and
activity reports from fixed chronyc commands. They use only the local Unix
socket, CSV mode, a short timeout and zero retries. Hostnames are not reverse
resolved. Offsets remain seconds, frequency values ppm and reachability octal.
Rows and report sizes are bounded. Generated UCI configuration and the last
60 service log lines are fixed-path reports, limited to 32 KiB; the config reader
refuses a leaf symlink. There is no arbitrary chronyc command endpoint and no
immediate clock-stepping command.

Six backend tests and two frontend tests cover source grammar and bounds,
NTS availability, paired settings, actual CSV responses, competing-daemon
checks, command allowlists, values with line breaks and bounded/symlink-safe
reports. Browser coverage
uses a local Chrony server with clock control disabled and a dedicated port.
It verifies cancellation, invalid fields, pool normalization, staged apply,
explicit competing-daemon stop, actual source selection and NTP packet exchange,
serving a local client, source replacement through the apply trigger and
recovery. The client probe uses `-Q`, which never changes the clock. The fixture
restores UCI and service startup/running state and stops its private peer.
Separate tests cover both translations, light/dark accessibility and a real
read-only rpcd account, including denial of the competing-daemon control.

Not exercised: NTS handshakes, symmetric peers, public pools, DHCP-provided
sources, WAN-wide client access, clock steps and smoothing convergence, physical
hardware or signed-feed installation. Reference clocks, arbitrary base-file
editing and authentication key management remain outside the UCI editor.
