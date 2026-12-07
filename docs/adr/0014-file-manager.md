<!-- SPDX-License-Identifier: Apache-2.0 -->

# ADR-0014: Advanced file management shares the protected transfer engine

Status: accepted

File Manager needs the filesystem browser plus editing, metadata changes and
recursive duplication. It depends on nuci-app-filebrowser and imports that
app's transfer/path libraries. Its own nuci.filemanager object has separate
privileged read and root-equivalent write ACL groups. ADR-0013's protected paths,
session ownership, staging and bounds apply equally to both applications.

Text/hex editing is limited to 1 MiB. Saves compare the opened revision before
beginning a replacement, then use the existing atomic chunked upload protocol.
UTF-8 text preserves a BOM; binary data remains editable as hexadecimal. Search
runs in a disposable worker with a deadline, including user regular expressions.
Layout settings belong in browser localStorage, never raw /etc/config files.

Metadata changes use numeric Unix IDs and ordinary permission bits, refuse
symlinks and verify an opened descriptor inside a fixed timed helper. Copies
run as detached, timed jobs, with bounded traversal, no symlink dereferencing,
and no special files. A private destination-side directory hides incomplete
copies until rename. Cancellation prevents publication; an active native copy
can take up to the job deadline to finish. Removal waits for owned copy jobs
and cleans only verified staging directories, preserving published files.

These are privileged administration tools, not a filesystem sandbox. External
concurrent changes are detected through metadata checks, without claiming an
atomic filesystem snapshot or protection against a hostile root process.
