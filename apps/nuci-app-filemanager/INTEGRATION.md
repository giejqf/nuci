<!-- SPDX-License-Identifier: Apache-2.0 -->

File Manager is an independent filesystem application with a directory view, an
editor for one file at a time and layout settings. It depends on nuci-app-filebrowser for the protected
path policy and chunked transfer engine (ADR-0013/0014); it has no LuCI runtime
or separate backend daemon. Its own `nuci.filemanager` object and ACLs expose
privileged reads separately from root-equivalent writes.

The browser supports hidden files, symlink navigation, current-page sorting,
paged directories, upload, download, creation, rename,
nonrecursive removal, selection/inversion and confirmed batch removal.
Properties accept ordinary three-digit octal permissions and numeric UID/GID;
bounded account projections show names without password fields. Changes are
immediate. UCI, virtual filesystems, overlay/ROM and internal state retain the
shared write protection; settings belong in their normal staged pages.

The editor handles files up to 1 MiB as UTF-8 or hexadecimal bytes. Switching
modes preserves bytes and BOMs; editing text in a browser normalizes line
endings to LF. Invalid UTF-8 and NUL-containing data open in hex mode. Saves
reject a stale opened revision before beginning the existing atomic upload
protocol. Text, hexadecimal and regular-expression search runs in an inline
worker, capped at 1000 matches with a deadline of two seconds. Matches are
reported as line numbers of a text and as byte offsets in hex mode. Layout
preferences stay in localStorage: the height of the file list and the editor
(number field or the panel's corner), column widths (number field, pointer or
arrow keys on the handle) and line numbers. Below 1200 px the file list has no
panel of its own; rows are stacked and the page scrolls.

Duplication runs one detached native `cp -pRP` job at a time, preserving symbolic
links without following them. Preflight and post-copy checks bound the tree to
4096 entries, 32 levels and 256 MiB; special files and protected paths are
refused. Ordinary ownership/permissions are preserved and special mode bits
are stripped. A private destination-side container hides intermediate data.
Only a complete copy with unchanged source/destination metadata is renamed
into place. The native worker is timed at 120 seconds, with one second of
force-kill grace. Cancellation prevents publication and cleanup waits for the
native copy to exit. Copy controls are bound to the authenticated session.

Removing the app cleans its own unfinished transfers/copy state, preserving
published files and File Browser's separate uploads. No recursive deletion is
exposed to the UI. This tool is for trusted administrators; metadata checks do
not provide a filesystem snapshot or confinement against a hostile root user.

Verified with the installed SDK APK on ARM QEMU. Eight ucode and three frontend
tests, four Chromium tests and the package removal/reinstall preservation cycle
pass. Browser coverage includes real text/BOM and binary saves/download,
malformed hex, external-change rejection, all search modes and a terminated
pathological regex, ownership/permissions, recursive copy/cancellation, batch
removal, keyboard resizing and persisted preferences. German/dark, Chinese/light
accessibility and all 12 real read-only write denials pass. Saves refresh the
browser listing so later operations use the new revision.

All eight installed payload files match source. Twenty-four recorded target RPC
calls cover all 16 methods. Core system/network/firewall/uhttpd hashes remain
unchanged; owned fixtures/transfers are removed. Package removal cleans only
manager-owned unfinished work and preserves published bytes and a separate
File Browser transfer. Repeat with `tools/qemu/test-filemanager-package.sh`.

APK SHA-256: `0cc68d5bfe5d506969ae5065305bd5f44a3ae3ff567cc13b0b9f1ec771cf64cb`.
Entry: 56.1 KiB gzip. Full repository tests: 217 frontend and 354 ucode.
Strict checks, lint, formatting, translations, licenses, syntax and size pass.
Metadata checks are not snapshots and can miss changes preserving that metadata;
remote/NFS filesystems and hostile root concurrency remain untested.
