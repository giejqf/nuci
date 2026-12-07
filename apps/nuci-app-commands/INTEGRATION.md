# Custom Commands integration

This is an independent NuCI application. It uses no LuCI runtime, configuration,
controller or source code. The upstream application was consulted only to identify
its configuration and execution contract.

[ADR-0011](../../docs/adr/0011-configured-commands.md) defines the explicit privilege
and transport choices. Commands execute as root. `nuci-app-commands` grants viewing;
`nuci-commands-manage` grants UCI definition management;
`nuci-commands-run` grants execution. A user with execution alone cannot replace
the configured program. The RPC reads committed configuration using its own UCI
cursor, never a caller-supplied executable.

Each `command` section in `nuci_commands` has a label (`name`), an absolute
`executable`, a UCI list `args`, optional `param=1` for additional arguments,
and a `timeout` from 1 through 300 seconds (default 30). The editor uses JSON
arrays to preserve argument boundaries, spaces and empty arguments. Definitions
use host staging, with cancel/save/apply behavior. Unapplied definitions cannot
replace the command selected by an execution request.

Executable files must be root owned, executable, not writable by group/others,
and in `/bin`, `/sbin`, `/usr/bin`, `/usr/sbin`, `/usr/libexec` or
`/etc/nuci/commands`. No traversal or relative path is accepted. Arguments have
individual, combined and count limits. Executable scripts may encapsulate complex
administrator-defined actions; this app does not parse shell command strings.
The selected program determines the meaning and effects of its own arguments.
This is a privileged administration tool, not a sandbox.

Jobs use the existing NuCI detached runner. A small app helper applies the
64 KiB file-size limit and GNU timeout to the child only. Standard output and
standard error share the bounded log. The status method returns at most 64 KiB
of escaped text and job completion, omitting the runner's command metadata.
The page downloads this same output as a text file. Programs can cause lasting
effects even if later terminated; these effects are outside UCI rollback.

Differences from upstream: no automatic import from the LuCI config, no shell
command-line parser, and no anonymous public execution/download links. Those
links do not fit NuCI's authenticated `/ubus` model. Output is combined text;
binary downloads and streamed unlimited output are not provided.

Verification covers validators, root ownership and permissions, literal argv,
unknown IDs, opt-in extra arguments, time/output bounds, cancellation/staging,
real executable output and download, timeout termination, separate run-only
permissions, anonymous denial, translations, accessibility and read-only users.

Verified 2026-11-11 against the installed APK: four browser checks pass in 37.1 seconds. Four ucode and two frontend tests pass, with strict types, lint, catalogs, syntax, license and size checks. All six immutable installed files match source; the configuration is restored and owned jobs/users are removed. Entry: 26.2 KiB gzip. APK SHA-256: `20b6687a42833abb3766fb4a00d242efe1756d9523cbbcd611d0d1172c6b6485`.
