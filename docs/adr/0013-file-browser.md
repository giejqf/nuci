# ADR-0013: Privileged file browsing through bounded ubus calls

- Status: Accepted
- Date: 2026-11-12

The official File Browser app is a filesystem tool, not a separate web service.
NuCI must provide browsing, hidden files, binary upload/download and removal
without LuCI's file widget, broad `file.exec` grants or cgi-io.

The app supplies `nuci.filebrowser` methods with separate read and write ACL
groups. Filesystem read access can expose router secrets; write access is
administratively equivalent to root. These groups are not a filesystem sandbox
and must be assigned only to trusted administrators. No arbitrary command is
executed. All names/paths and numeric limits are validated on the server.

Directory listings are bounded. Downloads use 32 KiB base64 ranges; uploads use
32 KiB base64 chunks to a private temporary file in the destination directory.
An explicit finish verifies size and destination metadata, then atomically
renames that file. Existing contents remain intact until finish. Upload state is
bound to the authenticated ubus session, bounded globally and expires after
inactivity. State/session metadata and internal staging names are excluded from
the browser. Every request stays below uhttpd's 64 KiB JSON-RPC input limit;
large files do not use rpcd's size-limited `file.read` or a new HTTP endpoint.
Content I/O runs in a fixed ucode helper with GNU timeout (3 seconds, forced
termination after another second). This bounds FIFO/path-race stalls without
adding arbitrary file.exec grants or leaving an unbounded synchronous read in
rpcd. The helper verifies the opened descriptor is a regular file before I/O.

Ordinary files/directories and symlink navigation are supported. Device/FIFO/
socket contents and virtual proc/sys trees are excluded. Uploads do not follow a
final symlink. Parent/destination identity is checked again before replacement.
Deletion is nonrecursive and explicitly confirmed; rename refuses replacement.
File operations take effect immediately and have no UCI rollback.

UCI configuration editing remains in host-staged settings pages. The file tool
refuses writes to `/etc/config`, its backing `/overlay` paths, protected virtual
paths and its own transfer state. Ancestor-directory moves that would relocate
these paths are refused. Canonical parent paths and inode identity checks cover
ordinary symlink/bind aliases. This guard prevents normal file management from
bypassing the apply protocol; it does not confine an administrator with root-
equivalent file-writing privileges against deliberately installing executable
code or otherwise changing the router.

Individual files are limited to 256 MiB, active uploads to eight and declared
upload bytes to 512 MiB total. The browser downloads to a Blob and may need
substantial client memory. Reads check file metadata between ranges but do not
create an atomic snapshot of files modified concurrently. Interrupted transfers
expire; external renames of an upload's parent can require manual cleanup of the
reserved staging file. These limits and behavior are documented in the app.
