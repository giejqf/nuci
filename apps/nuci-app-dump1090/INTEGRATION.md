# ADS-B receiver integration

Independent NuCI implementation for OpenWrt `dump1090` 10.2-r1. No LuCI code
or runtime dependency. Primary contracts are the [OpenWrt package and init](https://github.com/openwrt/packages/tree/openwrt-25.12/utils/dump1090)
and [FlightAware decoder 10.2](https://github.com/flightaware/dump1090/tree/v10.2).

Services → Dump1090 provides 41 active native UCI controls: receiver/device,
input sample files, gain/frequency, network-only operation, raw/Beast/BaseStation
ports, output buffering, CRC controls, location/range, console output and JSON
reports. Port collections are comma-separated; `0` disables a listener. The
buffer exponent is bounded to the native maximum 7 and the flush threshold to
1244 bytes. Multiple receivers use separate output directories; conflicting
correction flags, writable/unowned report directories and overlapping output
paths, including aliases through symlink parents, are refused server-side.
Unknown UCI options and metadata are preserved. Adding a receiver creates a
disabled network-only instance with network listeners disabled, ready for review.

Twelve historical options are preserved in a separate read-only legacy section
until the operator explicitly stages their removal. They include old embedded
HTTP controls and no-op/obsolete options in the current decoder. The old `snip`
option invokes a standalone stdin utility and is not a daemon mode. The current
native init always passes `--html-dir /usr/share/dump1090` from its default
config, while the actual installed 10.2 binary rejects that argument and exits.
The app-owned generated controller sources the native init, retains its fixed
argument/configuration handling, and omits `html_dir`, obsolete `debug`, and
stdin-only `snip` arguments. It also routes stderr to the service log. Other
native invocation semantics remain in place.

The controller validates before start, adopts a running native service through
procd, records/disables the native boot choice, and restores that choice on
removal. A running receiver restarts after a valid apply; stopped receivers stay
stopped. Installation does not start a previously stopped receiver. Removing
the UI/controller does not start the old native controller. After removal, the
stock init's unsupported HTML argument returns if still present in the config.
Explicitly clearing the legacy options also removes that obsolete UCI value.

The native backend package separately configures a uhttpd instance for its own
web interface. This app does not embed that interface, its map tiles or other
external resources. Its browser reads only authenticated `/ubus` data. Existing
native uhttpd configuration and backend package post-install behavior are not
changed by these app hooks. The legacy embedded HTTP port/directory controls
are not substitutes for that independent uhttpd configuration.

`nuci.dump1090 status` reads selected native `aircraft.json`, `receiver.json`
and `stats.json` fields. Individual files are limited to 256 KiB and must be
regular files. At most 16 configured receivers and 500 aircraft across the whole
response are returned, with truncation indicators. Aircraft identifiers are
validated/deduplicated; positions, altitude, speed, signal and counters have
bounded numeric types. Process arguments and job logs are omitted. Receiver
coordinates come from the native published receiver metadata, honoring the
configured JSON location accuracy. Stale reports remain visibly marked after
receiver shutdown. Altitude/speed in native JSON are feet/knots regardless of
the metric console switch.

`service` accepts only the adapter's fixed start/stop/restart/enable/disable
commands as detached jobs. `report` reads a fixed bounded service log. The ACL
allows read-only users to inspect reports and their receiver configuration while
denying service and UCI writes. All configuration edits use host staging and
Save & Apply; the page never commits directly.

Verified on ARM QEMU with the actual SDK APK: six ucode and two frontend tests
pass. Four final installed-APK browser tests pass: host-staged configuration,
real standard ADS-B frames over loopback, altitude/CPR position reports, actual
raw TCP output, an applied port change and PID replacement, two concurrent
receivers with isolated report directories, boot controls, diagnostics, removal
of the last receiver, German/Chinese catalogs, light/dark accessibility and a
real read-only user's denied UCI/service writes. The aircraft table and log
are keyboard-scrollable. Six ucode tests also cover bounds, directory alias
conflicts, zero configured receivers, bounded/redacted data and service argv.
The frontend schema consistency and validation tests both pass.

All four former boot/running combinations pass final-APK adoption/removal with
byte-identical receiver/network/firewall/uhttpd configuration and native init,
restored original boot choices and generated controller removal. Repeat with
`tools/qemu/test-dump1090-lifecycle.sh`. Its native-running fixture explicitly
removes the stock unsupported HTML argument and uses network-only operation.
All eight immutable files and the generated controller match source. The APK
SHA-256 is `125552b27df73c98b063949a08683f14f12eb89934cf08ff16cf5642dee529af`.
Original receiver configuration is restored, both controllers are stopped/boot
disabled, and private report fixtures are removed.

Strict Svelte/TypeScript, ESLint, formatting, licenses, translations, ucode syntax
and bundle sizes pass. Entry: 35.1 KiB gzip. Full repository tests: 206 unit/
component and 318 ucode. Physical SDR reception/tuner settings, I/Q playback,
Mode A/C, actual Beast/MLAT feeds and real external aircraft networks remain
untested. The lab uses no radio and contacts no external aircraft service.

The decoded test aircraft is 40621d at 38,000 ft and approximately 52.266°N,
3.939°E. Historical position frames require realistic timing: flooding both
positions correctly fails the native speed-plausibility check. Replaying them
three seconds apart produces valid native CPR coordinates.
