<!-- SPDX-License-Identifier: Apache-2.0 -->

The independent IRQ balance app retains native irqbalance 1.9.5-r1, its
foreground procd service and reload trigger. All settings are reflected in argv
or environment, so no alternate daemon, adapter or manual affinity-write RPC is
needed. The native init reads only the named irqbalance section; other sections
are preserved and identified as ignored.

The form stages all six official settings through the host: enabled, deepest
cache, interval, excluded CPU list, excluded IRQ list and debug output. Native
parsing requires positive cache/interval values despite LuCI's uinteger UI.
Excluded CPUs are bounded online IDs and at least one CPU remains eligible.
IRQ exclusions are bounded nonnegative integers; missing IRQs can be retained
for hotplug. The native daemon cannot balance a single-CPU system, so start is
unavailable there. Debug output remains in the normal system log.

Status reads a bounded /proc/interrupts snapshot and requested/effective
per-IRQ affinity lists. CPU columns and numeric IRQs are parsed without assuming
fixed column counts; cumulative counters remain decimal strings. Snapshot limits
are 256 KiB, 256 CPU columns and 512 numeric IRQ rows. Affinity queries do not
write masks. Managed IRQs may retain a different effective affinity.

A native one-shot probe on the isolated two-CPU storage VM moves eligible IRQs
from CPU 0 to CPU 1 with CPU 0 excluded. Managed IRQs retain their kernel-chosen
placement. All original masks are restored after the probe. Functional browser
checks use that explicitly owned VM and snapshot/restore every affinity mask;
no balancing commands target the primary VM.

Installed-APK browser verification exercises the six settings, validation and
local staging, then applies CPU 0 exclusion while IRQ 46 is separately excluded.
The real native daemon moves eligible IRQ 47 to CPU 1 and retains IRQ 46 on CPU 0.
Applying CPU 1 exclusion restarts the daemon and moves IRQ 47 back to CPU 0.
Boot actions, apply while stopped, German/dark and Chinese/light accessibility,
and a real read-only user's denied service and UCI writes pass. Test teardown
restores the original configuration and all requested affinity masks. Only the
explicit isolated SMP fixture enables this functional test.

The final SDK APK is nuci-app-irqbalance-0.6.0-r1.apk (SHA-256
fee0a5aea088f6942b7740a111b129ea5b18270f085140bf7b45c9baa2930257).
All five installed files match source. Four native boot/running combinations
preserve PID, boot choice, config, native init and core config across UI
removal/reinstallation. Three recorded calls cover both methods. Six backend
and two frontend tests pass; repository totals are 223 frontend and 372 ucode.
Entry size is 32.9 KiB gzip. Physical hardware, CPU hotplug and throughput are
not claimed; the owned two-CPU QEMU proves native affinity selection only.
