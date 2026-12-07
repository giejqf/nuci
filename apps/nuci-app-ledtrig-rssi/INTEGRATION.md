<!-- SPDX-License-Identifier: Apache-2.0 -->

Independent RSSI LED app for stock rssileds release 4. The official app adds
five native trigger fields; NuCI exposes them alongside monitor definitions
because it has no general LED editor. Existing LED sections can be converted
explicitly to RSSI. Other system/LED options stay intact. References:
[official trigger](https://github.com/openwrt/luci/tree/openwrt-25.12/applications/luci-app-ledtrig-rssi)
and [native package](https://github.com/openwrt/openwrt/tree/openwrt-25.12/package/network/utils/rssileds).

A profile's iface references a stable named system.rssid section; that monitor's
dev selects the actual wireless netdev. Refresh is microseconds (10,000–60,000,000,
default 200,000), threshold is a quality percentage and updates require a strict
change greater than the threshold. Minimum/maximum quality are inclusive 0–100.
The unchanged native engine computes (quality + offset) * factor, clamps to
0–255 within the quality range and turns off outside it. Signed offsets/factors
are supported if arithmetic remains safe for native 32-bit ints, including the
unavailable-quality value -1. The LED driver can impose its own lower maximum.
A local slider previews the engine calculation without touching hardware.

Native rc.common backgrounding, per-device PID files and absent reload hooks
cannot reconcile removed/changed devices. ADR-0015 documents the generated
procd controller, private validated argv files and running-only system reloads.
Only stock PID-file instances with the verified executable/device are adopted.
Original native boot choice is saved/disabled while managed. Installation while
stopped does not alter LED state; activation alone selects the none trigger.
Stopping clears the controller's recorded LEDs. Uninstall restores original
native boot and transfers an active engine back to the stock service; a stopped
engine stays stopped. Native code is unchanged and there is no LuCI runtime.

Bounds are 32 monitors, 128 LED sections, 128 enumerated hardware entries and
64 legacy PID files. Missing hardware stays configured and cannot start until
a wireless interface and referenced LED are available. Monitor/device and LED
ownership must be unique. Manually launched untracked processes are not adopted.

The actual native probe associated two mac80211_hwsim interfaces, observed
70/70 iwinfo quality and drove a kernel userspace LED to brightness 100. The
fixture is tools/qemu/rssi-lab.sh; no wireless/network UCI is changed. It uses
existing simulated phys and a private /dev/uleds descriptor, not physical RF/LED
hardware. The functional browser case requires NUCI_RSSI_LAB=1; unrelated test
runs skip only that explicit hardware case.

Verified 2026-11-13: six backend/two frontend tests and four installed-APK
browser cases pass with the explicit virtual hardware fixture enabled. Actual
native brightness 100, offset/factor 180, range suppression 0 and saturation
255, old-PID cleanup after device changes, stop-to-zero, staging/cancellation,
preview/overflow/reference guards, boot controls and apply while stopped pass.
German/dark, Chinese/light accessibility and read-only service denial pass;
a separate read-only run also verifies direct system-UCI write denial.

All four native boot/running combinations pass twice each through installation
and removal: verified PID-file adoption, active transfer to stock, original boot
restoration, untouched stopped brightness 77 and unchanged system/native/core
files. Seven persistent payload files and the generated init match source;
the successful install hook is consumed. Four recorded calls cover both methods.
Original system restored, controller/native stopped/boot disabled, owned virtual
interfaces/LED/processes/profiles removed and uleds unloaded. No physical RF,
electrical LED, hotplug or real-failure claims.

Entry size: 32.0 KiB gzip. Repository tests: 229 frontend and 391 ucode.
APK SHA-256: 3fb4146307cdfc0e6dbd533b048698043656695231dc05fa5cb58aae9698323a.
Strict checks, repository lint/format/license/i18n/syntax, build and size pass.
