# ADR-0011: Authenticated configured commands

Status: accepted (2026-11-11)

## Context

The application inventory includes custom commands. The existing file.exec ACL
is a fixed binary allowlist and must not become a general command executor.
LuCI's command configuration and controller are not NuCI dependencies. NuCI's
transport and session model also do not provide anonymous executable links.

## Decision

`nuci-app-commands` owns `/etc/config/nuci_commands`. A command contains a label,
an absolute executable, an ordered argument list, an optional additional-argument
flag and a timeout. The administrator's committed command sections constitute
the allowlist. The execute RPC accepts only a section ID and optional argument
array; it never accepts an executable or replaces the configured arguments.

The ordinary app ACL grants inspection. Separate groups grant configuration
management and execution, so an operator may run predefined commands without
being able to replace their definitions. The privileged capability is explicit:
commands execute as root. Only root-owned executable files in system binary
locations or `/etc/nuci/commands/` are accepted. Arguments are passed directly;
there is no shell command string, interpolation, quoting parser or public route.

Jobs run through the existing detached runner and an app helper, with a bounded
timeout and file-size resource limit. Output is escaped text, combines stdout and
stderr, and can be downloaded from the authenticated page. The helper owns its
resource limits and does not change rpcd's limits. Job status exposes bounded
output and completion, not a general file read interface.

## Consequences

Operators must apply definitions before running them. Existing LuCI commands
are not automatically imported. Shell syntax is not interpreted; complex work
belongs in an administrator-installed executable script. Anonymous execution
and public download links are intentionally absent. Commands that change
networking directly do not participate in UCI rollback: the administrator is
responsible for the selected program's behavior.
