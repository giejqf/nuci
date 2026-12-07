# CrowdSec Firewall Bouncer integration

Independent NuCI implementation for OpenWrt 25.12's
`crowdsec-firewall-bouncer` 0.0.34-r1. No LuCI code or runtime dependency.
Primary contracts: [OpenWrt native init and package](https://github.com/openwrt/packages/tree/openwrt-25.12/net/crowdsec-firewall-bouncer), [native configuration](https://github.com/crowdsecurity/cs-firewall-bouncer/blob/v0.0.34/pkg/cfg/config.go), [nft backend](https://github.com/crowdsecurity/cs-firewall-bouncer/blob/v0.0.34/pkg/nftables/nftables.go), and [hook construction](https://github.com/crowdsecurity/cs-firewall-bouncer/blob/v0.0.34/pkg/nftables/nftables_context.go).

The page stages 21 service settings through the host's UCI model. A single enabled
bouncer is supported because the native init shares one generated configuration
and fixed global tables. Other UCI section types and unknown options are preserved.
The `crowdsec` manifest declaration selects the longer connectivity settle window.

Native integration findings:

- `daemonize` is ignored by this version. The native program already stays in
  the foreground and remains tracked by procd.
- The stock init hard-codes `insecure_skip_verify: true`. The NuCI generator
  enables certificate verification by default; the explicit TLS setting can
  disable it. The native jail is retained with the public system CA store mounted.
- The stock YAML always includes both hooks. Disabling its input/forward flag
  can therefore leave an unrestricted chain created by the daemon. The NuCI
  generator includes only the selected hooks, while retaining the native nft
  setup and its interface exclusions.
- The generated YAML uses JSON-quoted string scalars, preserving literal API
  credentials without native sed interpolation. It is created with mode 0600.
- A generated controller sources the native init and overrides configuration,
  jail setup and reload lifecycle. Valid applied changes restart a running
  bouncer during apply. Manual Stop removes its trigger; stopped services stay
  stopped until explicitly started.
- The controller is generated outside the APK file list. First adoption records
  native boot state, stops/disables the native controller and preserves whether
  the daemon was running. Upgrades retain current adapter choices. Removal stops
  and deletes the generated controller and restores native boot state without
  changing the CrowdSec UCI configuration. The stock init resumes its original
  behavior, including its TLS defaults, if subsequently used without this app.
- The native nft backend strips CIDR suffixes and uses ordinary address sets.
  Only exact-IP decisions are reliably supported; the UI states this limitation.
  Its rules also accept established connections before checking bans.

Status returns process/boot state, configuration validity, named kernel counters
and set metadata from the two fixed CrowdSec tables. Terse nft output omits set
contents so status cost does not grow with the decision list. Captured output is
bounded to 64 KiB per family and 256 metadata records. Counters remain decimal
strings for locale-aware formatting without JavaScript integer rounding.
Credentials, raw configuration and daemon logs are not returned by the status API.
Running describes the process, not successful API connectivity.

Tests use private host HTTP/HTTPS API fixtures and disposable veth namespaces.
They exercise authenticated decision fetching, real ICMP ban/drop counters,
decision removal, interface exemptions, per-hook disabling, native reload after
apply, rejection of a self-signed API certificate with verification enabled and
the explicit verification override. Separate sources avoid confusing established
conntrack exemptions with new-connection enforcement. Other checks cover private
configuration permissions, boot controls, both translations, accessibility and a
real read-only rpcd user.

Live CrowdSec accounts, CA-signed remote APIs, IPv6 packet filtering, forwarded
packet enforcement and physical WAN hardware remain untested. The local test API
is not a public CrowdSec service and no external decisions or accounts are used.

Verified 2026-11-11: four installed-APK browser checks pass in two minutes, plus
a repeated read-only check with direct UCI-write denial. All four original
boot/run combinations pass adoption/removal with the configuration hash retained.
Eight immutable files and the generated controller match source. Private test
interfaces, namespaces, firewall allowances, API servers and TLS certificates
are cleaned up. Entry: 33.1 KiB gzip; app tests: six ucode and two frontend. APK
SHA-256: `640060bd3c6f5d9764917ba31c3bfbef63715f66cd741563fca13d85291d5fe4`.

Full repository verification also passes: 192 unit/component tests and 286 ucode tests.
