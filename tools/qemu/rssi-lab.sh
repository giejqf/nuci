#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Owns only nuci-rssi-* simulated interfaces/LED; never changes UCI wireless.
set -euo pipefail
source "$(dirname "$0")/common.sh"
case "${1:-}" in start|stop) ;; *) echo 'Usage: rssi-lab.sh start|stop' >&2; exit 2 ;; esac
if [ "$1" = stop ]; then
 lab_ssh 'sh -s' <<'STOP'
set -eu
nuci_home=/tmp/nuci-rssi-lab
[ -d "$nuci_home" ] || exit 0
for file in ap.pid sta.pid led.pid; do
 if [ -f "$nuci_home/$file" ]; then
  pid="$(cat "$nuci_home/$file")"
  case "$pid" in ''|*[!0-9]*) exit 1 ;; esac
  kill "$pid" 2>/dev/null || true
 fi
done
sleep 1
iw dev nuci-rssi-ap del 2>/dev/null || true
iw dev nuci-rssi-sta del 2>/dev/null || true
rm -rf "$nuci_home"
echo 'RSSI lab fixtures removed'
STOP
 exit 0
fi
lab_ssh 'sh -s' <<'START'
set -eu
nuci_home=/tmp/nuci-rssi-lab
[ ! -e "$nuci_home" ]
[ -d /sys/module/mac80211_hwsim ]
[ -c /dev/uleds ]
[ ! -e /sys/class/net/nuci-rssi-ap ]
[ ! -e /sys/class/net/nuci-rssi-sta ]
mkdir -m 700 "$nuci_home"
ucode -e 'import {writefile} from "fs";let raw="nuci-rssi-led";while(length(raw)<64)raw+="\u0000";writefile("/tmp/nuci-rssi-lab/control",raw+b64dec("/wAAAA=="));'
cat > "$nuci_home/led.sh" <<'LED'
#!/bin/sh
exec 3<>/dev/uleds
dd if=/tmp/nuci-rssi-lab/control bs=68 count=1 >&3 2>/dev/null
exec sleep 86400
LED
sh "$nuci_home/led.sh" > "$nuci_home/led.log" 2>&1 & echo $! > "$nuci_home/led.pid"
sleep 1
[ -e /sys/class/leds/nuci-rssi-led/brightness ]
iw phy phy0 interface add nuci-rssi-ap type __ap
iw phy phy1 interface add nuci-rssi-sta type managed
cat > "$nuci_home/ap.conf" <<'AP'
interface=nuci-rssi-ap
driver=nl80211
ssid=NuCI-RSSI-Lab
hw_mode=g
channel=1
auth_algs=1
wpa=0
AP
hostapd -B -P "$nuci_home/ap.pid" "$nuci_home/ap.conf" > "$nuci_home/ap.log" 2>&1
cat > "$nuci_home/sta.conf" <<'STA'
network={
 ssid="NuCI-RSSI-Lab"
 key_mgmt=NONE
}
STA
wpa_supplicant -B -P "$nuci_home/sta.pid" -i nuci-rssi-sta -c "$nuci_home/sta.conf" > "$nuci_home/sta.log" 2>&1
nuci_wait=0
while ! iw dev nuci-rssi-sta link | grep -q 'Connected to'; do
 nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 30 ] || { tail -20 "$nuci_home/sta.log"; exit 1; }; sleep 1
done
[ "$(ubus call iwinfo info '{"device":"nuci-rssi-sta"}' | jsonfilter -e '@.quality')" = 70 ]
echo 'RSSI lab ready: hwsim STA quality 70/70, userspace LED max 255'
START
