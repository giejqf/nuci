# ClamAV integration

Independent NuCI frontend for OpenWrt `clamav` and `freshclam` 1.4.3-r2 on
OpenWrt 25.12.0 armsr/armv8. No LuCI code, runtime or RPC dependency. Contracts:
[OpenWrt standalone package](https://github.com/openwrt/packages/tree/openwrt-25.12/net/clamav),
[ClamAV 1.4.3 source and configuration samples](https://github.com/Cisco-Talos/clamav/tree/clamav-1.4.3),
and [native scanning documentation](https://docs.clamav.net/manual/Usage/Scanning.html).

The three local-draft panels cover 84 fields: scanner, signature updater and
mail filter. Done stages known options into the host; Cancel discards edits and
unknown settings remain intact. Fields have server-side validation for bounded
numbers, literal addresses, socket syntax, sizes and paths. Generated config
paths are limited to `.conf` files under `/etc/clamav`. The updater's PID file is
fixed by the native init and is not exposed; foreground flags are service
implementation details, with the native milter normalized to foreground mode
when its settings are saved. Multiple mirrors/URLs/databases cannot be represented
by the native single-string UCI generator and are outside these panels.

A target probe confirmed that native clamd forks away from procd: it reports
stopped while PONG and a real custom-signature detection still succeed. Thin
`nuci-clamav` and `nuci-freshclam` adapters source the installed init scripts and
retain their configuration generators. Fixed helpers add the supported `-F`
flag. FreshClam reload explicitly stops before start because its native start
refuses an existing PID file. The native milter stays its own controller.
Service actions are fixed jobs; scanner connection tests and database reloads
also run as jobs, so a busy scanner cannot block rpcd.

Adapter init templates live outside `/etc/init.d`. The setup hook records the
original stock boot flags, adopts running services, and creates controllers
with the same boot choices; newly installed UI packages do not unconditionally
start a disabled updater. Later setup runs preserve adapter choices. Removal
stops/removes generated controllers and restores stock boot flags, retaining
native configuration and signature files.

`freshclam.freshclam.nuci_custom_only` is a NuCI setting. In custom-only mode,
both daemon and one-shot update use native `--update-db=custom --no-dns` and do
not fetch the official databases. A one-shot job independently emits a temporary
configuration from validated fields, invokes native FreshClam and removes that
file afterward. Normal mode updates standard and configured custom databases.
A running updater must be stopped before an immediate update to avoid lock
conflicts. Directory permissions and database ownership must permit the scanner
to read the result: native custom database files can be mode 0600. A custom
signature test is not evidence that the router can hold the full public database.

Read-only scans use the native clamd client with descriptor passing and no
quarantine or removal action. Scan roots are restricted to `/mnt`, `/media` and
`/tmp`; traversal, symlink components, special files and NuCI job directories are
refused. Exit status 1 is a detection result, distinct from execution failure.
Status exposes procd state, boot choices, bounded signature-file metadata and
jobs. Generated-config and log reports are limited to 32 KiB and config reads
refuse a leaf symlink. There is no arbitrary command or file-content endpoint.

Host coverage checks all target defaults, native formats and bounds, scan-path
isolation, metadata limits, fixed job arguments, custom-update configuration and
bounded reports. Browser coverage uses harmless text markers and a tiny custom
signature database, not malware or a full public database. It explicitly makes
shared fixture files readable and assigns the database directory to `nobody`,
matching the scanner and updater. rpcd file writes create private files even
when mode 0644 is requested. The test exercises staged
edits, clean/detected scans, real custom updates, signature reload, scanner
configuration reload, updater/milter startup and boot controls. All four original boot-flag combinations were tested through real APK removal
and reinstallation, with config/signature hashes retained and no unsolicited
starts. A separate migration test adopts already-running legacy daemons under
procd, retains disabled boot flags and verifies PONG. Separate cases
cover both translations, light/dark accessibility and a real read-only user.

Not exercised: full public signature downloads or their memory requirements,
mail delivery policies, on-access scanning, exotic archive formats, public TCP
listeners, physical hardware and signed-feed installation. These settings control
the native backend; they do not extend its detection engine or replace an MTA.

Repeated package cycles exposed the stock rpcd source-descriptor leak. The app
requires `rpcd-mod-nuci >= 0.5.0-r4` (ADR-0010). Final APK cycles preserve objects
at 173–179 descriptors; sessions and saved UCI deltas survive native reloads.
The final core/app pass all eight selected browser checks, including the reload
regression and all three apply/rollback cases.
