#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Requires the explicit rssi-lab.sh simulated radio/userspace LED fixture.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-ledtrig-rssi-0.6.0-r1.apk"
[ -f "$nuci_apk" ]
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_RSSI_LIFECYCLE'
set -eu
umask 077
nuci_home=/tmp/nuci-rssi-lifecycle
[ ! -e "$nuci_home" ]
[ -f /tmp/nuci-rssi-lab/sta.pid ]
[ -e /sys/class/leds/nuci-rssi-led/brightness ]
mkdir -m 700 "$nuci_home"
cp -p /etc/config/system "$nuci_home/system"
wait_empty() {
 n=0
 while pidof rssileds >/dev/null; do n=$((n+1)); [ "$n" -le 10 ] || return 1; sleep 1; done
}
wait_light() {
 n=0
 while [ "$(cat /sys/class/leds/nuci-rssi-led/brightness)" != "$1" ]; do n=$((n+1)); [ "$n" -le 15 ] || return 1; sleep 1; done
}
cleanup() {
 if [ -x /etc/init.d/nuci-rssi ]; then /etc/init.d/nuci-rssi stop >/dev/null 2>&1 || true; /etc/init.d/nuci-rssi disable; fi
 /etc/init.d/rssileds stop >/dev/null 2>&1 || true
 /etc/init.d/rssileds disable
 wait_empty || true
 cp -p "$nuci_home/system" /etc/config/system
 if ! apk info -e nuci-app-ledtrig-rssi >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-ledtrig-rssi-0.6.0-r1.apk >/dev/null; fi
 /usr/libexec/nuci/rssi-controller prepare
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
if [ -x /etc/init.d/nuci-rssi ]; then /etc/init.d/nuci-rssi stop; fi
apk del nuci-app-ledtrig-rssi >/dev/null
/etc/init.d/rssileds stop >/dev/null 2>&1 || true
wait_empty
uci set system.nuci_rssi_pkg=rssid
uci set system.nuci_rssi_pkg.dev=nuci-rssi-sta
uci set system.nuci_rssi_pkg.refresh=200000
uci set system.nuci_rssi_pkg.threshold=0
uci set system.nuci_rssi_pkg_led=led
uci set system.nuci_rssi_pkg_led.name=NuCI_RSSI_Package
uci set system.nuci_rssi_pkg_led.sysfs=nuci-rssi-led
uci set system.nuci_rssi_pkg_led.trigger=rssi
uci set system.nuci_rssi_pkg_led.iface=nuci_rssi_pkg
uci set system.nuci_rssi_pkg_led.minq=0
uci set system.nuci_rssi_pkg_led.maxq=100
uci set system.nuci_rssi_pkg_led.offset=0
uci set system.nuci_rssi_pkg_led.factor=1
uci commit system
for boot in 0 1; do
 for running in 0 1; do
  /etc/init.d/rssileds stop >/dev/null 2>&1 || true
  wait_empty
  if [ "$boot" = 1 ]; then /etc/init.d/rssileds enable; else /etc/init.d/rssileds disable; fi
  if [ "$running" = 1 ]; then /etc/init.d/rssileds start; wait_light 100; else echo 77 > /sys/class/leds/nuci-rssi-led/brightness; fi
  sha256sum /etc/config/system /etc/init.d/rssileds /etc/config/network /etc/config/wireless /etc/config/firewall /etc/config/uhttpd > "$nuci_home/before.sha"
  for cycle in 1 2; do
   apk add --allow-untrusted /tmp/nuci-app-ledtrig-rssi-0.6.0-r1.apk >/dev/null
   ! /etc/init.d/rssileds enabled
   [ "$(cat /etc/nuci-rssi/enabled)" = "$boot" ]
   if [ "$boot" = 1 ]; then /etc/init.d/nuci-rssi enabled; else ! /etc/init.d/nuci-rssi enabled; fi
   if [ "$running" = 1 ]; then
    /etc/init.d/nuci-rssi running
    wait_light 100
    [ ! -f /var/run/rssileds-nuci-rssi-sta.pid ]
   else
    ! /etc/init.d/nuci-rssi running
    wait_light 77
   fi
   ubus call nuci.rssi status >/dev/null
   sha256sum -c "$nuci_home/before.sha" >/dev/null
   apk del nuci-app-ledtrig-rssi >/dev/null
   [ ! -e /etc/init.d/nuci-rssi ]
   [ ! -e /etc/nuci-rssi ]
   [ ! -e /tmp/nuci-rssi-runtime ]
   if [ "$boot" = 1 ]; then /etc/init.d/rssileds enabled; else ! /etc/init.d/rssileds enabled; fi
   if [ "$running" = 1 ]; then
    [ -s /var/run/rssileds-nuci-rssi-sta.pid ]
    kill -0 "$(cat /var/run/rssileds-nuci-rssi-sta.pid)"
    wait_light 100
   else
    ! pidof rssileds >/dev/null
    wait_light 77
   fi
   sha256sum -c "$nuci_home/before.sha" >/dev/null
  done
  echo "PASS boot=$boot running=$running: verified native adoption/transfer, boot restoration, stopped LED state and unchanged system/native/core files"
 done
done
NUCI_RSSI_LIFECYCLE
