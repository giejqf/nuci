# NoPorts / CSSH NPD integration

Independent NuCI implementation for native OpenWrt `csshnpd` 1.1.1-r1. It uses
`/etc/config/sshnpd`, `/etc/init.d/sshnpd` and the installed `sshnpd`/`at_activate`
programs. No LuCI code or runtime dependency.

Primary contracts: [OpenWrt package/init/enrollment script](https://github.com/openwrt/packages/tree/openwrt-25.12/net/csshnpd),
[daemon CLI](https://github.com/atsign-foundation/noports/blob/c1.1.1/packages/c/sshnpd/src/params.c),
[daemon initialization](https://github.com/atsign-foundation/noports/blob/c1.1.1/packages/c/sshnpd/src/main.c),
[enrollment implementation](https://github.com/atsign-foundation/at_c/blob/60ba6ec38c5cfa78929f709291dcd9f2ad9ddbac/packages/atauth/src/run_enroll_command.c),
and [atKeys format](https://github.com/atsign-foundation/at_c/blob/60ba6ec38c5cfa78929f709291dcd9f2ad9ddbac/packages/atclient/src/atkeys.c).

Network → NoPorts stages arbitrary native instances and all nine native UCI
settings: device/manager atSigns, device name, additional arguments, enrollment
OTP, enabled flag, advertised username, home directory and PID file. Settings
use the host apply protocol. The native init has no UCI reload trigger: explicitly
Restart after applying changes. The native `user` option supplies environment and
advertised SSH identity; it does not drop the daemon's root privileges.

Additional arguments are validated against the installed CLI's known options.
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

The page explains how to generate an OTP using the already activated account
on the client machine and displays its approval command. Enrollment requires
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

Verified 2026-11-11: six backend and two frontend tests pass. All four
installed-APK Chromium checks pass in 51.1 s; all seven immutable payload files
match source. Native UCI metadata is explicitly excluded from option validation.
The native daemon is stopped with boot disabled, configuration values are restored
and private test homes/sockets are cleaned up. Enrollment job directories are 0700
with 0600 command/log files. Full repository: 196 unit/component and 298 ucode
tests pass. Entry: 28.6 KiB gzip. APK SHA-256:
`aca1b74103c7a04d4d0325fccb8cc587574eaf75efb741ec86cf37bb561487b6`.
