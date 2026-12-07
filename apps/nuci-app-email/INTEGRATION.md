<!-- SPDX-License-Identifier: Apache-2.0 -->

E-MailRelay is an SMTP server, forwarding proxy, one-shot forwarding client and
optional POP server. This independent implementation uses OpenWrt's native
`emailrelay` 2.6 executable and `emailrelay` UCI configuration. It has no LuCI
runtime dependency. All 33 native configuration fields are represented, with
host staging and rollback-aware apply. Extra arguments are literal argv entries
from a server-side allowlist, never a shell command or positional config file.
The daemon user cannot be overridden through the UI. External executable filters
must be root-owned, non-writable programs; the native daemon runs them as its
unprivileged user. Configuration-write ACL membership is privileged mail-routing
and filter administration.

The native init opens a procd instance before checking whether a section is
enabled. A disabled first section can prevent a later enabled instance from
starting. The app's own controller instead validates enabled sections, prepares
private per-instance argv files and opens only enabled named instances. It keeps
foreground logging and uses persistent respawn only for server processes; the
one-shot client mode is not respawned. A valid apply restarts running instances,
while stopped instances remain stopped. Install adopts the previous running and
boot states; removal restores the native boot choice without starting it.
Existing native configuration, messages and uploaded files are preserved.

Authentication/TLS uploads are limited to 32 KiB and 128 versions. Upload returns
only a new path and size; the path is staged through the host before use.
Authentication files and private keys remain owner-only. CA certificates are
readable by the native daemon group because its TLS library loads trust stores
after dropping privilege. Version directories prevent access to other uploaded
secrets. No method reads credentials or mail bodies back to the browser.
Explicit cleanup removes only unreferenced managed versions older than 180 s,
preserving the apply/rollback window. The UI disables cleanup while file paths
have staged changes. Client TLS verifies against system CAs by default; custom
trust files/directories and native TLS name options are supported.

Status reports at most 16 instances, process/boot state, native version/TLS
capability, validation results, file presence/size/permissions and bounded spool
counts. Queue traversal has a global 1,024-entry budget, at most 64 child
folders and one level of nesting. It never returns message file names, sender
addresses, bodies, process arguments or service logs. Service actions are fixed
detached jobs. Upload and cleanup have a separate `nuci-email-files` write ACL;
read-only users cannot change UCI, service state or private files.

Verified with the installed SDK APK on ARM QEMU: eight ucode and two frontend
tests, four Chromium tests and all four boot/running-state lifecycle combinations
pass. The browser round trip uploads a private certificate, stages paths and TLS
requirements, rejects plaintext mail and wrong credentials, authenticates over
STARTTLS, forwards a synthetic message over verified TLS and retrieves its body
through authenticated POP STLS. A replacement upload stays inactive until apply;
a simultaneous listener change reloads running instances. Boot controls,
German/Chinese catalogs, dark/light accessibility and real read-only UCI/service/
upload/cleanup denials pass. Native configuration and private fixture hashes stay
unchanged through installation/removal. All ten immutable files and generated
controller match source. Original native configuration is restored and both
controllers are stopped/boot disabled; synthetic queues/uploads are removed.

The native POP server sends a fresh +OK greeting after STLS. New spool directories
are explicitly chmod 0750 after creation because rpcd's umask 077 otherwise
removes group access and prevents POP body retrieval. Existing directory
permissions are preserved. The host regression also runs under umask 077.

The APK SHA-256 is
`50f53d7f108a18d330fa1c1af45c8b5fd34faa5abb46ce8bf77a0a45b1168fe5`.
Entry: 34.7 KiB gzip. Full repository tests: 208 frontend and 326 ucode.
Strict types, lint, licenses, translations, syntax and size checks pass.
Repeat the lifecycle matrix with `tools/qemu/test-email-lifecycle.sh`.

All integration mail is synthetic and stays on guest loopback. No mail is sent
externally. Mutual TLS, remote SMTP providers, POP per-user mailboxes, DNSBL,
external filters and one-shot client delivery remain untested on target.
Extra arguments accept only the documented server-side long-option allowlist;
arbitrary config-file/user/log/pid-file and inline-secret passthrough are rejected.
