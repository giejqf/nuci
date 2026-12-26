<!-- SPDX-License-Identifier: Apache-2.0 -->

This implements the router filesystem browser from the official application,
not management of the separate File Browser web service. It uses no LuCI file
widget, cgi-io or broad file.exec permissions. ADR-0013 records the design.

Read access is explicitly privileged and may expose router secrets. The separate
`nuci-filebrowser-write` group permits root-equivalent file administration.
These permissions are for trusted administrators, not a filesystem sandbox.
There is no shell command interface. The RPC validates paths, names, ownership,
revisions, transfer sizes and operation arguments on the server.

The page browses normal directories, follows safe symlink navigation, shows
hidden entries by default, paginates using opaque directory cookies and offers
binary upload/download, rename, new directories and confirmed nonrecursive
removal. Special devices, FIFO/socket contents and virtual proc/sys/dev trees
are excluded. Names use valid UTF-8, at most 255 bytes per component/1024 per
path, without traversal/control characters or the reserved `.nuci-upload-`
prefix. Listings process at most 1000 entries or 128 KiB of entry data per page;
the page shows 200 rows at a time (a phone needs seconds for a thousand) and
Next/Previous reach the rest. Refresh after concurrent directory changes.

Writes to UCI configurations stay in host-staged settings pages. The browser
refuses `/etc/config`, backing overlay/ROM writes, virtual trees and internal
transfer state. Canonical paths and device/inode checks reject symlink/bind
aliases, including physical ancestors of relocated configuration roots. Known
protected rows/directories disable write controls. Other file operations are
immediate and have no UCI rollback; the UI makes this explicit.

Uploads use session-owned private state and 32 KiB binary/base64 chunks to a
fresh private file in the destination directory. A timed fixed ucode helper
performs content I/O and checks opened descriptors before reading/writing.
It has a 3-second deadline with forced termination after another second, keeping
path/FIFO races from causing an unbounded rpcd content read. Destination/parent
identity and exact offsets/sizes are checked again. Finish replaces atomically;
existing bytes stay intact until then. Final symlink replacement is refused.
New files default to 600; ordinary existing permission bits and uid/gid are
preserved unless another mode is selected. Special permission bits are removed.
Cancellation/removal/expiry clean only verified app-owned staging inodes.
Package removal aborts unfinished transfers and preserves committed files.
External parent renames can still require manual cleanup of the reserved stage.

Each file is limited to 256 MiB, uploads to eight and declared upload bytes to
512 MiB total. Transfers expire after 15 minutes of inactivity; new transfers
also prune expired state. Downloads verify metadata between 32 KiB ranges and
assemble a Blob in browser memory. They are not atomic snapshots of concurrently
modified content. Every upload request stays below uhttpd's 64 KiB input limit,
and no rpcd file.read/256 KiB limit or extra HTTP transport is used.

Ten ucode tests cover validation/UTF-8, protected roots and aliases, bounded
metadata, session ownership, atomic/partial/empty/binary transfers, cancellation,
conflicts and stage hardlinks, exact ranges, fixed timed worker argv, file
management, quota/expiry and relocated configuration ancestors. Two frontend
tests cover path/byte validation and complete binary chunk encoding. Native
binary, immutable HTTP-injected session and actual bind-alias probes pass.

Four final installed-APK Chromium tests pass: a 1 MiB+17-byte all-byte-values
binary uploads, hashes and downloads exactly under a Unicode filename; hidden
entries, symlink navigation, folder creation, rename, session isolation, partial
replacement/cancellation and confirmed removal work. Every one of 1105 files is
reached once through bounded pagination, and Next/Previous navigation works.
UCI aliases refuse writes and disable controls. The upload label has explicit
text contrast; light/dark, German/Chinese and read-only write-control/seven-method
denial checks pass. Production system/network/firewall/uhttpd hashes are unchanged.

Real APK removal cleans an unfinished replacement without altering committed
bytes, removes the manifest/plugin and restores them on reinstall. Repeat with
`tools/qemu/test-filebrowser-package.sh`. All ten installed files match source.
Owned data fixtures and transfer/session state are removed.

APK SHA-256:
`a619a9580b07d74bbb20a326abfd95e90e2a5bc63ad7cabd84749933eef4ecce`.
Entry: 32.5 KiB gzip. Full repository tests: 214 frontend and 346 ucode.
Strict types, lint, formatting, licenses, translations, syntax and sizes pass.
