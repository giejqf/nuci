# NuCI

A fast, modern web interface for OpenWrt 25.12. It is a new frontend, not
built on LuCI: a Svelte 5 single-page app that talks to the router through
stock `rpcd`/`ubus` and a few small ucode plugins.

> Status: 0.5. All v1 page groups (Status,
> System, Network, Firewall), a first-run setup wizard, non-root users,
> German and Simplified Chinese, and twelve apps are implemented and tested
> end to end on OpenWrt 25.12 armsr/armv8 (QEMU). See
> [docs/releases](docs/releases) for release notes, [AGENTS.md](AGENTS.md) for
> the architecture, the locked decisions and the plan, and
> [docs/adr](docs/adr) for decisions made along the way.

Apps: WireGuard, Dynamic DNS, UPnP, SQM, firmware upgrade (ASU), traffic usage
(nlbwmon), Adblock, DNS over HTTPS, Wake on LAN, frp client, media server
(miniDLNA) and web server (uHTTPd).

Sequential application coverage is tracked in [docs/app-ports.json](docs/app-ports.json).
The first new port is `nuci-app-frps` (Services → frp server), with staged server
configuration and service controls. The inventory distinguishes existing
implementations from reviewed parity; third-party feeds are not yet inventoried.

## Layout

| Path | What |
|------|------|
| `apps/web` | The SPA (Vite + Svelte 5 + Tailwind v4 + DaisyUI v5) → `/www/nuci/` |
| `apps/nuci-app-*` | First-party apps, one package each (see above) |
| `packages/*` | `@nuci/rpc`, `@nuci/uci`, `@nuci/ui`, `@nuci/i18n`, `@nuci/app-sdk`, `@nuci/app-kit` |
| `rpcd/` | ucode plugins (`nuci.*` ubus objects), shared libs, ACLs, host tests |
| `server/*.uc` | `uhttpd-mod-ucode` handlers: events (SSE), apply probe, transfers |
| `feed/` | OpenWrt package feed: `nuci`, `nuci-base`, `rpcd-mod-nuci`, `nuci-app-*` |
| `tools/qemu/` | QEMU lab for development and e2e |
| `e2e/` | Playwright tests against the QEMU lab |
| `docs/adr/` | Architecture decision records |

## Development

The SDK, Image Builder, QEMU and firmware tests default to **OpenWrt 25.12.6**
from [tools/openwrt-version](tools/openwrt-version). Set `OPENWRT_VERSION` to
override them together. Use a new lab name or a fresh overlay when switching
versions. An existing overlay retains its original firmware.

Prerequisites: Node 22+, pnpm, `qemu-system-x86`, `qemu-img`, `socat`,
`zstd`, Docker (only on non-x86_64 hosts, for the SDK and Playwright), and a
host `ucode` at the router's revision (`tools/install-ucode.sh`).

```sh
pnpm install
pnpm dev                 # Vite on :5173, proxies /ubus and /nuci/events to $NUCI_ROUTER
pnpm test                # vitest + ucode host tests
pnpm lint && pnpm check  # eslint, prettier, license headers, svelte-check, ucode -c
pnpm build && pnpm size  # build + bundle budget

tools/qemu/start.sh      # boot OpenWrt 25.12.6 x86/64 (downloads the image once)
tools/qemu/provision.sh  # deps, root password (tools/qemu/.env), removes LuCI
tools/sync.sh            # push the working tree to the lab router
pnpm e2e                 # boot/provision if needed, sync, run Playwright
tools/sdk/build.sh       # build .apk packages into dist/feed/
```

## Installing on a router

For **25.12.6**, use `nuci-base` **0.5.0-r4 or later** from this checkout.
The stock August uHTTPd build can fail to start with the November ucode
module from the package feeds. The revised package requires compatible
versions of the server and both modules and refreshes rpcd's login ACL.
The older v0.5.0 release predates these fixes.

Build the three architecture-independent core packages on the development host.

```sh
pnpm build
NUCI_SDK_PACKAGES="rpcd-mod-nuci nuci-base nuci" tools/sdk/build.sh
```

Copy just those three APKs from `dist/feed/` to an empty directory on the
router. In that directory run `apk update && apk add --allow-untrusted ./*.apk`
for your own local build. Install optional apps individually. The 25.12.6
ARM64 and x86/64 feeds currently lack the `antiblock` backend required by
`nuci-app-antiblock`.

For a published release, check its package revisions before using the signed
feed. The following example points to the older v0.5.0 release.

```sh
BASE=https://github.com/giejqf/nuci/releases/download/v0.5.0
wget -O /etc/apk/keys/nuci-feed.pem "$BASE/nuci-feed.pem"
echo "$BASE/packages.adb" >> /etc/apk/repositories.d/customfeeds.list
apk update && apk add nuci
# optional apps (nuci-app-<name>): wireguard ddns upnp sqm asu nlbwmon adblock
#                                  https-dns-proxy wol frpc minidlna uhttpd
```

To produce a signed feed yourself, run `NUCI_FEED_KEY=key.pem tools/release.sh`.

Then open `http://<router>/nuci/`.

## License

Apache-2.0. See [LICENSE](LICENSE).
