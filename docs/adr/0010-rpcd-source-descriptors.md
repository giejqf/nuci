# ADR-0010: Bound source descriptors across rpcd reloads

Status: accepted (2026-11-11)

## Context

On the pinned OpenWrt 25.12 runtime, rpcd's ucode compiler retains open source
files for the lifetime of each program. They lack close-on-exec. SIGHUP freezes
sessions and re-executes rpcd, carrying those descriptors into the new process.
The lab grows from 178 to 349 descriptors after one reload; repeated real APK
installation/removal eventually reaches its 1024 descriptor limit and loses
NuCI objects with `No file descriptors available` compilation errors.

Native references: [rpcd reload implementation](https://github.com/openwrt/rpcd/blob/master/main.c),
[ucode plugin lifecycle](https://github.com/openwrt/rpcd/blob/master/ucode.c),
[musl's fdopen implementation](https://git.musl-libc.org/cgit/musl/tree/src/stdio/__fdopen.c),
and [the pinned fs bindings](https://github.com/jow-/ucode/blob/85922056/lib/fs.c).
The plugin API has no shutdown callback to destroy its VMs before self-exec.

## Decision

During the `nuci.apps` plugin's initialization, a private runtime helper enumerates
`/proc/self/fd`. It considers only read-only descriptors for `.uc` source files
under `/usr/share/rpcd/ucode/` or `/usr/share/ucode/`, and marks them close-on-exec
with `fdopen(fd, "re")` through the pinned fs binding. Stock OpenWrt's musl
sets FD_CLOEXEC for this mode, without architecture-specific ioctl numbers. Descriptors are
not closed while source programs are active. Wrapper handles are pinned in the
module's global state, so garbage collection cannot close the borrowed handles.
The old process image and wrappers disappear together at exec or process exit.

An early pass bounds even rapid reloads before startup completes. A one-shot
timer in rpcd's existing uloop then marks sources opened by later plugins,
keeping normal reloads at one generation. The stock `ucode-mod-uloop` binding
is an explicit dependency; no separate event loop is started. Config
files, sockets, pipes and unrelated descriptors are untouched. No public method,
additional daemon or arbitrary descriptor operation is added.

The new core package uses a clean rpcd restart once at installation, recovering
even an already-exhausted old process. This invalidates existing sessions on that
core upgrade. Ordinary app package hooks continue using native SIGHUP reload,
which preserves sessions and saved UCI deltas. ClamAV requires the fixed core.

## Consequences

This is a Linux and pinned-runtime workaround, not a replacement for an upstream
close-on-exec fix. Remove it when the supported platform fixes source ownership.
Keep the wrappers alive: closing a borrowed descriptor directly, or letting its
wrapper be collected while the program still owns it, would be unsafe.
Validation must include real repeated reloads, bounded descriptor counts,
surviving sessions/UCI deltas and installed-package lifecycle operations.

## Verification

The final r4 APK matches source. Twenty native reloads and 500 manifest calls
keep 179 descriptors and preserve the original session and saved UCI delta.
Real ClamAV package removal/reinstallation cycles stay at 173–179 descriptors
with core and app objects available. The committed reload browser regression,
all four ClamAV checks and all three apply/rollback checks pass together. Three
host tests cover path/flag selection, borrowed-handle pinning and attach failure.
