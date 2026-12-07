# Cloudflared integration

Independent UI for the OpenWrt 25.12 cloudflared service; no LuCI code or runtime dependencies.

Primary contracts: [OpenWrt package and native init](https://github.com/openwrt/packages/tree/openwrt-25.12/net/cloudflared), [Cloudflare connector parameters](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/cloudflared-parameters/), and the installed cloudflared 2026.10.6-r1 CLI.

The app exposes all 15 native UCI settings in the literal `cloudflared.config` section. Interfaces remain a UCI list. The token takes precedence over local YAML configuration and origin certificate paths. Local files are managed outside this app; their contents are never fetched. Configuration changes use host staging and the native service's UCI reload trigger. The UCI enabled switch controls whether the process may start; the separate boot controls manage its init symlinks.

The status endpoint reports procd process state, boot state, validation and detached service job completion. Running means the process is running, not that Cloudflare authenticated a tunnel. Command arguments, logs, tokens and credential file contents are omitted. Metrics listeners entered here are limited to loopback addresses. Existing unknown options are preserved.

Tests: four ucode tests cover native field grammar, paths, secret isolation and fixed job commands; two TypeScript tests cover frontend validation. Browser coverage uses a real native daemon, synthetic nonfunctional credentials, an explicit loopback edge override and a catch-all HTTP 404 ingress. Native configuration validation and metrics run locally; no public tunnel or Cloudflare account is created. The suite checks staging/apply, UCI reload, service/boot controls, both translations, accessibility and a real read-only rpcd user.

Authenticated edge connections, remotely managed ingress and external traffic require operator-owned Cloudflare credentials and remain untested. Debug logs may contain request headers; this UI does not retrieve them.

Verified on 2026-11-11 against the installed noarch APK on OpenWrt 25.12.0 armsr/armv8: all four browser checks pass. Source and installed hashes match for all five shipped files. Entry: 31.2 KiB gzip. Repository tests: 186 unit/component, 270 ucode. APK SHA-256: `2cf06dc1ea3c8c2d2aa673374836cf253966a7b2058fc94e392821118ab658ad`.
