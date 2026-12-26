# Handover: NuCI 0.6 on OpenWrt 25.12.7

State of the repository after the 0.6 review of all packages. What changed for
users is in [docs/releases/v0.6.0.md](docs/releases/v0.6.0.md), the inventory of
the LuCI applications in [docs/app-ports.json](docs/app-ports.json) (of 111
entries, 104 are apps here, 4 are core pages, and 3 have no backend in OpenWrt
25.12: `polipo`, `shunt` and `splash`).

## How it was tested

Everything ran on the armsr/armv8 QEMU lab. **x86/64 and real hardware were not
tested.**

| Check | Extent |
| --- | --- |
| Packages | All 108 built with the 25.12.7 SDK. Installed on fresh 25.12.7 VMs (all but `antiblock`) and tested there; all apps that can be installed together also in one VM (without `strongswan-swanctl`, which excludes `libreswan`), and removed again without leftovers |
| Stock images | The three core packages on untouched 25.12.7 and 25.12.6 images |
| App specs | `e2e/tests/app*.spec.ts` against the installed packages, with the helper labs of `tools/qemu/` (IPsec, LLDP and LoRaWAN peers, simulated LEDs, a USB controller, a disk, two CPUs) |
| Removal and upgrades | `tools/qemu/test-*.sh`: settings, boot state and the running daemon survive removing and installing an app |
| Pictures | Every page with its tabs and dialogs at 390, 768 and 1440 px, light and dark; the apps also in German |
| Layout | `e2e/tests/layout.spec.ts` with all these apps installed: every page and tab at 320, 768 and 1440 px in English and at 390 px in German |

## Not tested

- **Hardware:** radios (only `mac80211_hwsim`), printers, serial adapters, UPS,
  SDR and LoRa receivers, SFP modules, cameras, LEDs, swconfig switches, routers
  with two firmware banks.
- **Services on the internet:** VPN and DNS providers, Tailscale, NextDNS,
  Cloudflare, PageKite, NoPorts, Let's Encrypt, block list downloads, the Tor
  network. The specs use local stand-ins.
- **`nuci-app-antiblock`:** its backend is missing from the ARM64 feed. Only host
  tests and the page without a backend ran on 25.12.7.
- **`nuci-app-rustdesk-server`:** OpenWrt has no `hbbs` and `hbbr`; tested with
  stand-in scripts.

## Known limitations

- **Startup page:** `rc init` runs inside rpcd, which has the umask 077. A stock
  service first started there can make a directory its own user cannot enter (for
  example `/var/etc/nut`), until the next boot. LuCI has the same problem. NuCI's
  own jobs use 022 (`rpcd/libexec/run-job`).
- **Upgrading a backend starts its stock service,** also where NuCI runs the
  daemon through a service of its own (`/etc/init.d/nuci-*`). Mosquitto, Basic
  Station and Libreswan replace it on Start; for the others the next boot ends it.
- **Read access includes secrets:** a user who may read an app's uci config sees
  the passwords stored in it. Whether to change that is one decision for all apps.
- **`qosify` hands uci values to `/bin/sh`,** so write access to its config is as
  good as root.
- **World-readable files of the backends:** snmpd's configuration with its
  communities, OpenList's `config.json`.
- **Privoxy** exits when an action or filter file is missing; the page does not
  check for that.
- **Travelmate** has no fields for its VPN and mail options.
- **NoPorts** accepts home directories below five fixed roots only.

## Before the next change

- `tools/install-ucode.sh` again if the host's `ucode` is older than 0.6: the
  regex flag `s` meant the opposite.
- One app from its package: `NUCI_SDK_PACKAGES=nuci-app-<id> tools/sdk/build.sh`,
  then its spec and `tools/qemu/test-<id>-package.sh` or `-lifecycle.sh`.
- Specs start from any state of the service: installing a package starts and
  enables it (`e2e/lib/service.ts`, `99-nuci-lab`).
