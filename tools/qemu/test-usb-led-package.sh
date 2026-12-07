#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Real kernel trigger and package preservation on the isolated USB router.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_USB_SSH_PORT:-2224}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-ledtrig-usbport-0.6.0-r1.apk"
[ -f "$nuci_apk" ]
usb_device() {
 python3 - "$1" <<'PY'
import os,socket,sys
commands={'add':'device_add usb-mouse,id=nuci-usb-package,bus=nuci-usb-controller.0,port=1','del':'device_del nuci-usb-package'}
with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
 s.settimeout(5);s.connect(os.environ.get('NUCI_USB_MONITOR','/tmp/nuci-usb-lab/monitor'))
 def read():
  data=b''
  while not data.endswith(b'(qemu) '):
   chunk=s.recv(65536)
   if not chunk:raise RuntimeError('Monitor disconnected')
   data+=chunk
  return data.decode(errors='replace')
 read();s.sendall((commands[sys.argv[1]]+'\n').encode());reply=read()
 if 'Error:' in reply:raise RuntimeError('Virtual USB request rejected')
PY
}
lab_put /tmp "$nuci_apk"
usb_device add
trap 'usb_device del' EXIT
lab_ssh 'sh -s' <<'NUCI_USB_PACKAGE'
set -eu
umask 077
nuci_home=/tmp/nuci-usbled-package
[ ! -e "$nuci_home" ]
[ -e /sys/class/leds/nuci-usb-led/brightness ]
mkdir -m 700 "$nuci_home"
cp -p /etc/config/system "$nuci_home/system"
cleanup() {
 if ! apk info -e nuci-app-ledtrig-usbport >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-ledtrig-usbport-0.6.0-r1.apk >/dev/null; fi
 cp -p "$nuci_home/system" /etc/config/system
 /usr/libexec/nuci/usb-leds
 echo none > /sys/class/leds/nuci-usb-led/trigger
 echo 0 > /sys/class/leds/nuci-usb-led/brightness
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
sleep 1
for active in 0 1; do
 if [ "$active" = 1 ]; then
  uci set system.nuci_usb_pkg=led
  uci set system.nuci_usb_pkg.name=NuCI_USB_Package
  uci set system.nuci_usb_pkg.sysfs=nuci-usb-led
  uci set system.nuci_usb_pkg.trigger=usbport
  uci add_list system.nuci_usb_pkg.port=usb1-port1
  uci commit system
  /usr/libexec/nuci/usb-leds >/dev/null
  expected=255
 else
  echo none > /sys/class/leds/nuci-usb-led/trigger
  echo 77 > /sys/class/leds/nuci-usb-led/brightness
  expected=77
 fi
 [ "$(cat /sys/class/leds/nuci-usb-led/brightness)" = "$expected" ]
 sha256sum /etc/config/system /etc/init.d/led /etc/config/network /etc/config/wireless /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd /sys/class/leds/nuci-usb-led/trigger > "$nuci_home/before.sha"
 if [ "$active" = 1 ]; then sha256sum /sys/class/leds/nuci-usb-led/ports/* >> "$nuci_home/before.sha"; fi
 for cycle in 1 2; do
  apk del nuci-app-ledtrig-usbport >/dev/null
  [ ! -e /usr/share/nuci/apps/ledtrig-usbport.json ]
  [ ! -e /usr/share/rpcd/ucode/nuci-usb-leds.uc ]
  [ ! -e /tmp/nuci-usb-leds ]
  [ "$(cat /sys/class/leds/nuci-usb-led/brightness)" = "$expected" ]
  sha256sum -c "$nuci_home/before.sha" >/dev/null
  apk add --allow-untrusted /tmp/nuci-app-ledtrig-usbport-0.6.0-r1.apk >/dev/null
  ubus call nuci.usb-leds status >/dev/null
  [ "$(cat /sys/class/leds/nuci-usb-led/brightness)" = "$expected" ]
  sha256sum -c "$nuci_home/before.sha" >/dev/null
  echo "PASS active=$active cycle=$cycle: kernel trigger/ports/brightness and native/system/core hashes preserved; payload removed/restored"
 done
done
NUCI_USB_PACKAGE
