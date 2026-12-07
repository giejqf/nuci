# Aria2 integration

Independent configuration frontend for OpenWrt's standalone `aria2` service.
It uses host UCI staging and apply; it does not import LuCI, proxy the native
JSON-RPC API, or bundle another download manager.

Verified backend: OpenWrt 25.12.0 armsr/armv8, `aria2 1.37.0-r3`.

- `aria2` sections define named procd instances `aria2.<section>`. Download
  directories must exist and be writable by the selected account. The native
  init creates configuration directories and generated files.
- The independent option table covers the init's 70 validated options plus its
  header and extra-setting lists, grouped into seven editor panels. Empty
  values retain native defaults. Every modal uses local drafts until Done.
- Authentication, port ranges, option bounds, lists, paths and aggregate size
  are checked before staging and before NuCI starts/restarts the service.
  Filesystem roots and common system directories cannot be configuration
  directories. Log filenames must be dedicated `aria2*.log` or `aria2c*.log`.
- Enabled instances require different RPC ports and non-overlapping config
  directories. The backend also resolves existing directory ancestors to
  identify aliases. The stock init recursively resets directory/file modes:
  starting two instances with one shared directory was observed to leave the
  first credential file at 0644. Separate directories retain mode 0600.
- The stock init omits `enable-dht=false`, while the daemon's IPv4 DHT default
  is true. NuCI preserves effective legacy DHT overrides when opening an editor,
  then writes disabled flags through supported `extra_settings` on Done.
  These flags are managed by the DHT controls and still go through staging.
- Native RPC listens on all addresses unless overridden in extra settings.
  The UI displays the configured endpoint and supports generating/revealing
  tokens locally. Downloads and queue control remain with native RPC clients.

`nuci.aria2` exposes `status`, allowlisted detached `service` actions and
`report`. Generated configuration/session reports use only the native reserved
filenames for a configured instance. Download logs require a dedicated basename.
Leaf symlinks are refused; file output is bounded to 64 KiB. Configured secrets,
headers, unknown generated options and download URIs are redacted. HTTP request
lines, Authorization lines, encoded RPC query targets and partial first lines of
truncated logs are handled before publishing reports. Redaction expansion is
bounded as well as input reads. No generic file or command
access is granted by the app ACL.

Twelve backend tests cover validators, actual native formats, action arguments,
DHT defaults, directory aliases, file restrictions and redaction boundaries.
Three frontend tests cover validation and DHT/directory normalization. Browser
coverage includes cancelled and invalid edits, token generation/reveal, staged
apply, real daemon options, authenticated download with byte comparison,
redacted files/logs, two concurrent instances, duplicate port/directory rejection,
private file modes, autostart/stop controls, translations and read-only ACLs.
The test-only oracle uses Aria2's documented GET parameter encoding because
`uclient-fetch` sends chunked POST bodies that the target rejects.

TLS, proxy, FTP/SFTP, live BitTorrent transfers and physical storage mounts have
not been exercised. They remain native backend features. Long-term session/DHT
storage and signed-feed installation are also unverified.

Backend sources:
[OpenWrt package and init](https://github.com/openwrt/packages/tree/openwrt-25.12/net/aria2),
[Aria2 manual](https://aria2.github.io/manual/en/html/aria2c.html).
