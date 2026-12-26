# NoPorts / CSSH NPD integration

Independent NuCI implementation for native OpenWrt `csshnpd` 1.2.3-r1. It uses
`/etc/config/sshnpd`, `/etc/init.d/sshnpd` and the installed `sshnpd`/`at_activate`
programs. No LuCI code or runtime dependency.

Primary contracts: [OpenWrt package/init/enrollment script](https://github.com/openwrt/packages/tree/openwrt-25.12/net/csshnpd),
[daemon CLI](https://github.com/atsign-foundation/noports/blob/c1.2.3/packages/c/sshnpd/src/params.c),
[daemon initialization](https://github.com/atsign-foundation/noports/blob/c1.2.3/packages/c/sshnpd/src/main.c),
[enrollment implementation](https://github.com/atsign-foundation/at_c/blob/60ba6ec38c5cfa78929f709291dcd9f2ad9ddbac/packages/atauth/src/run_enroll_command.c),
and [atKeys format](https://github.com/atsign-foundation/at_c/blob/60ba6ec38c5cfa78929f709291dcd9f2ad9ddbac/packages/atclient/src/atkeys.c).

Network → NoPorts stages arbitrary native instances and all nine native UCI
settings: device/manager atSigns, device name, additional arguments, enrollment
OTP, enabled flag, advertised username, home directory and PID file. Settings
use the host apply protocol. The native init has no UCI reload trigger: `status`
compares the running procd instances with the committed configuration and the page
asks for a restart (`restart_needed`) while they differ. The native `user` option supplies environment and
advertised SSH identity; it does not drop the daemon's root privileges.

Additional arguments are validated against the installed CLI's known options.
Version 1.2.3 added `--sshpublickey-permissions` (`-S`), `--policy-cache-size`
(0 to 64), `--client-key-check-secs` (0 to 86400) and
`--require-enrollment-signature`; it exits on an unknown option or a value out of
range, so these limits are checked here as well. Double quotes are accepted only in
the permissions value, which the daemon writes into `authorized_keys`.
Both `--option=value` and plain `--option value` work, as do supported short flags.
Arguments are stored in the native whitespace-separated scalar; shell quoting,
metacharacters, glob patterns and overriding the three dedicated identity fields
are rejected. Key-file overrides must be absolute `.atKeys` paths. Root-directory
and key-file overrides also determine the enrollment destination. Other native
options/sections are preserved.

`nuci.csshnpd status` returns instance identity, enable/process/key-presence and
enrollment-readiness flags, boot state and job status/exit codes. It never returns
OTPs, key contents, native command arguments or enrollment logs. Key presence is
not a validation of the file or proof of authentication. Running is a process
state, not proof of a successful NoPorts connection.

Enrollment has its own dialog per device: it explains how to generate an OTP using
the already activated account on the client machine and displays the approval
command. Enrollment requires
applied settings and no existing key file. `nuci.csshnpd enroll` takes only an
existing UCI section name; the helper reads its committed configuration, constructs
fixed native argv and invokes `at_activate enroll` with the native `noports`
namespace grants. The OTP does not appear in the persistent job command metadata.
A private umask, private newly created directories, final key mode 0600 and an
explicit existing-file refusal protect the key destination. The command is bounded
to three minutes using `timeout`; raw output remains in the private job directory.
Service actions run fixed init argv in a separate detached job. Read-only ACLs
allow status/configuration reads and deny both controls and enrollment.

Tests use synthetic RSA keys in the real atKeys format (AES-256-CTR with the
native PKCS#7 padding and zero IV, PKCS#8 private keys and SPKI public keys).
The installed daemon loads those keys and attempts a directory connection to a
private test endpoint. The endpoint deliberately does not authenticate an account.
The enrollment path is checked against the same isolated endpoint with a synthetic
OTP and must report failure without writing a key file or exposing the OTP.
Successful account enrollment/approval, authenticated NoPorts tunnels, external
atDirectory services and non-root SSH identities remain untested.

Verified 2026-12-25 on OpenWrt 25.12.7 armsr/armv8 with csshnpd 1.2.3-r1: eight
backend and two frontend tests and the four Chromium checks pass against the
running daemon and `at_activate`. Every text argument refuses a value with a line
break: since 25.12.7 `^` and `$` in ucode match at line breaks unless the pattern
has the `s` flag. The installed APK was last verified with 1.1.1-r1 on 2026-11-11.
