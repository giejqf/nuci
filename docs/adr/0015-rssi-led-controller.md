<!-- SPDX-License-Identifier: Apache-2.0 -->

# ADR-0015: Supervise the native RSSI LED engine

Status: accepted, 2026-11-13.

The native rssileds service is a legacy rc.common script. It backgrounds one
unchanged C process per system.rssid monitor, stores a PID file named after its
wireless device and has no configuration reload trigger. Its stop operation
looks only at current UCI devices, so changing/removing a device can orphan the
old process. A marker that merely restarts this script cannot reconcile it.

The NuCI app generates a procd controller around the same native foreground
binary. A bounded prepare helper validates monitor/LED references and arithmetic,
and emits private argument files. The controller uses argv, handles system
reloads only while running and lets procd terminate removed/changed instances.
It owns no network or wireless configuration. Non-RSSI system settings and
native options remain intact. Native boot enablement is saved and disabled while
the controller is installed. Only verified legacy PID-file instances are adopted;
untracked manually launched native processes are outside that ownership.

Uninstall stops the controller, restores the saved native boot choice and,
if the controller was active, starts the stock service against the preserved
compatible UCI configuration. A stopped controller remains stopped. Its generated
init, private ownership state and runtime argument files are removed. Upgrade
retains the ownership state and current controller boot choice.

The app is a standalone System page because NuCI has no general LED editor.
Existing LED sections can be converted explicitly to RSSI; other options are
preserved. Monitor IDs are stable named UCI sections and LED iface references
those IDs, rather than directly naming a physical netdev. Quality percentages,
microsecond intervals and signed offset/factor arithmetic follow the native
engine. Kernel uleds and simulated Wi-Fi provide test fixtures; no physical RF
or LED hardware behavior is claimed.

Ownership amendment: stopping RSSI clears only LEDs still using the none trigger
(or drivers without trigger selection). If another manager selected a different
kernel trigger, RSSI cleanup releases its ledger without writing brightness.
This makes conversion to a kernel trigger safe regardless of system-reload
callback ordering. A real uleds timer-trigger regression verifies the handoff.
