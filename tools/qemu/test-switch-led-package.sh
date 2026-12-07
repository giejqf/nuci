#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Unsupported target hardware must remain untouched across real package cycles.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-ledtrig-switch-0.6.0-r1.apk"
[ -f "$nuci_apk" ]
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_SWITCH_PACKAGE'
set -eu
umask 077
nuci_home=/tmp/nuci-switch-package
[ ! -e "$nuci_home" ]
[ -e /sys/class/leds/nuci-rssi-led/brightness ]
mkdir -m 700 "$nuci_home"
cp -p /etc/config/system "$nuci_home/system"
cleanup() {
 if ! apk info -e nuci-app-ledtrig-switch >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-ledtrig-switch-0.6.0-r1.apk >/dev/null; fi
 cp -p "$nuci_home/system" /etc/config/system
 /usr/libexec/nuci/switch-leds
 echo none > /sys/class/leds/nuci-rssi-led/trigger
 echo 0 > /sys/class/leds/nuci-rssi-led/brightness
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
uci set system.nuci_switch_pkg=led
uci set system.nuci_switch_pkg.name=NuCI_Switch_Package
uci set system.nuci_switch_pkg.sysfs=nuci-rssi-led
uci set system.nuci_switch_pkg.trigger=switch0
uci set system.nuci_switch_pkg.port_mask=0xffffffff
uci set system.nuci_switch_pkg.speed_mask=0xff
uci commit system
echo none > /sys/class/leds/nuci-rssi-led/trigger
echo 77 > /sys/class/leds/nuci-rssi-led/brightness
sha256sum /etc/config/system /etc/init.d/led /etc/config/network /etc/config/wireless /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$nuci_home/before.sha"
for cycle in 1 2; do
 /usr/libexec/nuci/switch-leds > "$nuci_home/result"
 grep -q '"skipped":[[:space:]]*1' "$nuci_home/result"
 apk del nuci-app-ledtrig-switch >/dev/null
 [ ! -e /usr/share/nuci/apps/ledtrig-switch.json ]
 [ ! -e /usr/share/rpcd/ucode/nuci-switch-leds.uc ]
 [ ! -e /tmp/nuci-switch-leds ]
 [ "$(cat /sys/class/leds/nuci-rssi-led/brightness)" = 77 ]
 sha256sum -c "$nuci_home/before.sha" >/dev/null
 apk add --allow-untrusted /tmp/nuci-app-ledtrig-switch-0.6.0-r1.apk >/dev/null
 ubus call nuci.switch-leds status >/dev/null
 /usr/libexec/nuci/switch-leds > "$nuci_home/result"
 grep -q '"skipped":[[:space:]]*1' "$nuci_home/result"
 [ "$(cat /sys/class/leds/nuci-rssi-led/brightness)" = 77 ]
 sha256sum -c "$nuci_home/before.sha" >/dev/null
 echo "PASS cycle=$cycle: unsupported LED unchanged, configuration/native/core hashes preserved, payload removed/restored"
done
NUCI_SWITCH_PACKAGE
