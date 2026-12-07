<!-- SPDX-License-Identifier: Apache-2.0 -->

Independent KSMBD configuration UI for native ksmbd-server 3.5.6-r1 on
OpenWrt 25.12. Retain the native foreground procd service, kernel backend and
hard-reset reload semantics. Global changes terminate existing SMB sessions.
No LuCI runtime or copied implementation is used. Sources:
[official UI semantics](https://github.com/openwrt/luci/tree/openwrt-25.12/applications/luci-app-ksmbd)
and [native generator](https://github.com/openwrt/packages/blob/openwrt-25.12/net/ksmbd-tools/files/ksmbd.init).

Global workgroup/description, logical network selection, guest IPC and legacy
protocol settings use host staging. Eleven share fields are edited in a dialog;
Done stages changes, Cancel discards them. Unknown native options are preserved.
Native config_get_sane fails to sanitize its destination variable, so NuCI
rejects sed replacement characters in global strings and section/line injection
in shares. Share paths must be absolute without traversal; spaces are allowed.
Names are unique ignoring case. Creation masks are octal permission masks.

The service already uses --n (an abbreviation of --nodetach). It regenerates
configuration and hard-stops KSMBD before restarting, since global changes are
ignored by a soft reload. Do not replace the controller. A regular custom
/etc/ksmbd/ksmbd.conf intentionally overrides the generated file; it is reported
and preserved. The normal symlink points to /var/etc/ksmbd/ksmbd.conf.

The fixed template editor saves directly, outside UCI staging, with a 16 KiB
limit, stale-content guard and atomic rename. Keep [global] and the four native
pipe placeholders. Explicitly restart to regenerate configuration and apply
template changes. Status exposes only existing account names from ksmbdpwd.db,
never password hashes; authenticated credentials are managed by native tools.
Metadata parses normal BusyBox modinfo output because -F is unsupported.

The initial native probe transferred files in both directions through a guest
SMB share using samba4-client. Original configuration was restored and the
service stopped; a metadata probe then identified the unsupported -F option.

Verified 2026-11-13: six backend/two frontend tests and four installed-APK
browser cases pass. Actual guest and authenticated SMB upload/download, guest
exclusion, applied read-only enforcement and 0640 file masks pass. Staged
cancellation/validation, native hard restarts, direct template regeneration,
placeholder/stale guards, connectivity settling, boot controls and apply while
stopped pass. German/dark, Chinese/light accessibility and read-only UCI/service/
template-write denials pass. Use NuCI's user API for the disposable authenticated
fixture account; the stock router has no adduser applet.

All four native boot/running package cases preserve PID, loaded kernel state
while running, boot/config/init, native template, private password database and
core configuration across UI removal/reinstallation. All five installed files
match source. APK entry: 32.6 KiB gzip; SHA-256:
762d20ffe224b036ee02c73ad844b2ab2ca9e06f808a224e9f583625ed76c119.
Repository totals: 227 frontend and 385 backend tests. Strict checks, build/size,
ESLint, formatting (documentation warning corrected), license/i18n and syntax pass.

Physical storage, WAN/IPv6 discovery, SMB1/Lanman, IPC browsing variants,
force-root/inherited ownership, live unload failures and custom regular config
files are not claimed. Account management remains native; no hashes are exposed.

Seven recorded calls cover all five methods. Final checks confirm original
config/template/password database restoration, native stopped/boot disabled,
kernel module unloaded and owned user/share/generated-config fixtures removed.
