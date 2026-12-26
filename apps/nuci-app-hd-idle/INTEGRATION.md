<!-- SPDX-License-Identifier: Apache-2.0 -->

This independent disk-idle app retains native hd-idle 1.05-r2 and its foreground
procd service. The native generator already uses `-d -i 0` followed by explicit
per-disk timers, so unconfigured disks are excluded. Known configuration changes
alter argv and are handled by the native reload trigger. No alternate daemon,
controller or manual spindown RPC is installed.

All four native settings use host UCI staging: enabled, whole-disk name, idle
interval and time unit. Seconds/minutes/hours/days are converted with a signed
32-bit seconds bound because the native daemon uses atoi(). Zero disables an
entry's automatic spindown. Canonical decimal input avoids shell arithmetic's
leading-zero ambiguity. Entries can be reordered; the last enabled entry for a
disk wins, matching the daemon's linked-list precedence. Disabled and missing
entries are retained.

The native C backend only processes whole disks named sd[a-z]+. It ignores
virtio block names, NVMe names and partitions. Every attached SCSI-style disk
can be chosen (USB bridges often misreport rotation); status lists other
attached devices as unsupported and leaves out virtual ones (loop, zram). Metadata and sector counters are read from bounded sysfs and
/proc/diskstats files. Status never queries power state or sends drive commands;
capacity uses 512-byte kernel sectors. No lsblk/file.exec grant is required.

Five backend tests cover native names, four-unit conversion/overflow/zero,
read-only device projection and counters, last-entry precedence and fixed
service controls. Two frontend tests exercise names and integer conversion.

The primary ARM lab cannot hot-plug a controller. Start an isolated copy with:

```sh
python3 tools/qemu/storage-lab.py --source arm
```

It syncs the primary guest, pauses it only for the disk copy, resumes it in a
finally path, and boots the copy with a disposable 16 MiB rotational SCSI disk.
The copy uses SSH 2223, HTTP 8081, and records complete CDBs in
/tmp/nuci-storage-lab/scsi.log. In another shell, run the browser test with
NUCI_HTTP_PORT=8081, NUCI_SSH_PORT=2223 and NUCI_STORAGE_TRACE pointing to that
file, after sourcing the private lab environment. The functional test refuses
to target disks unless the fixture trace, QEMU model and 16 MiB size match.
Other targets can still run translated/accessibility/read-only checks.

A native `hd-idle -d -t sda` probe succeeds on that isolated disk with no ioctl
error, and QEMU records `1b 00 00 00 00 00` (SCSI STOP UNIT). Physical spindle
speed, bridge compatibility and power consumption require real hardware; a
successful virtual SCSI request does not prove those properties.


Verified with the installed SDK APK on the isolated ARM storage VM. Five ucode
and two frontend tests, all four Chromium tests and all four native boot/running
APK lifecycle cases pass. The browser verifies real STOP UNIT CDBs after idle,
I/O resets, no repeated command while quiet, ordered duplicate precedence, zero
delay, service/boot actions, overflow validation, staging and apply while stopped.
German/dark, Chinese/light accessibility and real read-only UCI/service denials
pass. SCSI-command evidence is saved with the functional test output.

All five installed files match source. Three recorded calls cover both RPC
methods. APK removal/install preserves native PID/boot/config/init and core
configuration; repeat with `tools/qemu/test-hd-idle-package.sh`. Native config is
restored, daemon off/boot disabled and owned files removed. The primary lab was
resumed after a 1.15-second copy pause. The isolated storage VM remains available
for the next app's multi-CPU checks; quit its monitor to remove its temporary
copy and disposable disk when done.

Entry: 35.2 KiB gzip. Full repository tests: 221 frontend and 366 ucode. Strict
types, lint, formatting, licenses, translations, syntax, build and size pass.
APK SHA-256: `14ee22b967cabbec41f454c924238f3cc734e2f6aa4dce10ffe17f80d921210f`.
Physical spindle/power behavior, bridge compatibility, hot unplug and real-disk
failure behavior remain untested. Limits: 32 entries, 128 devices, signed
32-bit seconds, whole SCSI names only. The functional browser case requires the
explicit owned storage fixture and is skipped on other targets.
