# Docker management integration

Independent NuCI implementation for OpenWrt 25.12 Docker Engine 29.6.1-r2,
containerd 2.2.5-r2 and runc 1.3.6-r2. No LuCI code or runtime dependency.

The [Docker Engine API](https://docs.docker.com/reference/api/engine/) is used
through a local Unix socket. The installed Engine advertises API 1.55 with a
minimum of 1.40; automatic negotiation selects the supported intersection.
A configured API version is checked against the running Engine. The browser
uses only authenticated `/ubus` calls and never receives direct socket access.

Services → Docker provides sanitized inventories of containers, images,
networks, volumes, recent events and Engine information. Management operations
cover container creation, duplication, inspection, resource updates, rename,
start/stop/restart/pause/unpause/kill/removal, processes, actual statistics,
filesystem changes, logs, command execution and a bidirectional TTY. Image
operations include pull/push, filesystem import/export, image load/save,
Dockerfile builds, commit, tags, inspection and history. Network creation,
inspection, removal and container attach/detach, volume creation/inspection/
removal, disk usage and explicitly confirmed unused-resource pruning are
available. Every operation has a form of its own with checked fields for what is
commonly set (image, command, network, restart policy, published ports, volumes,
environment, limits); a JSON field takes any further Engine API option, and the
fields are laid on top of it. Duplicating a container fills this form from its
inspection. A command line is split into literal words at unquoted spaces; quotes
and backslashes keep words together, nothing is expanded and no shell is involved.
Operations that end or delete something ask first in their dialog.

All Engine HTTP requests run in detached jobs. Endpoint and method selection
come from a fixed operation allowlist; resource IDs, image references, paths,
command arrays, transfer tokens and payload lengths are validated server-side.
Commands are literal argv arrays inside the container. Workload management can
create privileged containers and host mounts, and is consequently a separate
powerful ACL from public inventory access. These actions change live Docker
state immediately and are outside UCI rollback. Cancellation stops the client
job; an operation already accepted by the Engine may have lasting effects.

Events cover the last hour, at most the 100 latest. The snapshot also names the
file system of the data directory (`info.RootFilesystem`, from `/proc/mounts`):
Docker's overlay snapshots cannot be stacked on the router's own overlay, so with
the stock `data_root` `/opt/docker/` in internal memory every container fails to
start with "err: invalid argument". The page then asks for a data directory on a
disk or partition of its own.

Inventory excludes environment, commands, labels, registry credentials, proxy
credentials and event attributes, and the command line the Engine puts into the
action of an exec event. Each inventory collection is limited to 500
rows and 64 KiB, with a truncation indication. Individual HTTP responses are
limited to 512 KiB, displayed logs to 64 KiB. Private job payloads and results
are not returned through public status. Registry passwords/tokens are read
inside the worker from the selected committed profile and passed to curl in
private header files, never process arguments; authentication responses omit
identity token values.

The TTY uses the Engine's exec upgrade over the local socket. Small authenticated
RPCs carry queued input and a bounded output ring. Its text terminal supports
80 × 24 characters, cursor movement, erase, control keys, arrows and paste;
colour attributes are ignored. Sessions last at most five minutes. Closing or
expiry terminates the specific exec session after checking its container cgroup
and process start time; it does not stop the container's main command.

Tar archives are transferred through 32 KiB base64 chunks, below the `/ubus`
request limit, with exact upload offsets and declared lengths. Private transfer
files use the Engine data disk, not a large browser request or RAM buffer on
the router. Transfers are limited to 256 MiB; upload/download ownership, file
modes, symlinks, token format and active worker use are checked. The UI removes
transfers after use and closes its console on page destruction. Incomplete
transfers after an abrupt disconnect may require administrator cleanup of the
private `.nuci-transfers` directory and matching `/tmp/nuci-docker` metadata.

Daemon globals, proxies, registry profiles and native firewall exclusions are
staged through the host UCI model. Settings include all options consumed by
the stock init generator; an alternative daemon JSON file retains support for
additional Engine options. Apply restarts a running daemon; a stopped daemon stays stopped until an explicit
Start. Restarting may interrupt containers. Registry profiles use the native auth
section fields. Public viewers cannot read either daemon or client UCI config.
The client connects only to a local Unix socket. TCP Engine listeners require
operator-managed access controls independent of NuCI.

The stock dockerd boot helper directly creates and commits network/firewall
sections. The generated `nuci-dockerd` controller sources the native configuration
generator but overrides boot and reload, avoiding those UCI mutation functions.
It also avoids the native generic process stop in favor of procd's own instance
termination. The generated configuration is private. Installation records the
stock boot choice, disables its controller, adopts a running instance after
waiting for its former PID, and leaves a stopped instance stopped. An update of
the app restarts the daemon only when the controller itself changed. Removal
stops the adapter and restores the original native boot choice without deleting
network or firewall configuration. Installing dockerd itself runs its native post-install network/firewall setup.
Removing it, including automatic dependency removal, invokes its native cleanup.
The app lifecycle tests retain the backend as an explicitly installed package;
the lab initially installed Docker with `--scripts=no` to preserve its network
fixture. The app hooks do not override the backend package manager scripts.

Optional bridge integration explicitly stages a docker0 device, unmanaged
Docker interface and Docker firewall zone with ACCEPT policies. Existing
conflicts are rejected before any staged edit. Network and firewall write
permissions are separate from daemon configuration. Review and apply these
changes through the host rollback protocol. Stopping or removing this app never
removes those network sections.

Verified 2026-12-25 on OpenWrt 25.12.7 armsr/armv8 with dockerd 29.6.1-r2: twelve
host ucode tests, eleven frontend tests and the four Chromium checks pass, the
first of them with Docker's data on the router's f2fs partition. It also covers a
refused pull whose reason is shown, an exit code other than zero, statistics and
process lists, a deletion that asks first and a daemon restart after an applied
setting. The sign-in, push and pull against the private registry fixture pass too.
The files were copied to the router; the APK and the adoption/removal
cycles were last verified on 25.12.0, see below.

History: verified on ARM QEMU with the actual SDK APK: eight host ucode tests, four
frontend tests and five installed-APK Chromium tests pass. The browser suite
imports a local BusyBox root filesystem, creates real containers/volumes/networks,
executes commands, exchanges interactive terminal input/output, verifies console
process cleanup, changes limits/names/pause state, transfers container archives,
commits/tags/builds/saves/loads images, checks persistent volume contents and
applies/restores staged daemon settings. A private in-memory Registry V2 fixture
verifies authenticated login, push and pull with an unchanged image ID. German
and Chinese catalogs, light/dark accessibility and real read-only users pass,
including direct denial of management, console and daemon/client config reads.
BusyBox ps supports only `w` on this target; it is the default process-list flag,
with a bounded client setting for other ps implementations.

All four former boot/running combinations pass final-APK adoption/removal with
byte-identical daemon/network/firewall config and native init, restored original
boot flags and removed generated controller state. Repeat with
`tools/qemu/test-dockerman-lifecycle.sh`. All 16 checked deployed files match
source, including the generated controller. The final APK SHA-256 is
`97ef01814bb6b99a90d5efcc5de454d425f5cdc700a2e58c2d76487e5f39452e`.

Strict types, ESLint, formatting, licenses, translations, ucode syntax and bundle
budgets pass. The entry is 42.3 KiB gzip; full repository tests pass: 204
unit/component and 312 ucode. TLS registries, GPU/rootless runtimes, alternate
storage plugins, transfers above the 256 MiB limit and physical hardware remain
untested. The private registry uses an explicit test-only insecure registry
setting, restored afterward. The lab restores daemon config, stops/disables the
controllers and removes its private Docker data and test resources afterward.
