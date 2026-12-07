#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Owned userspace LED fixture on the isolated storage-lab.py --usb router.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_USB_SSH_PORT:-2224}"
case "${1:-}" in start|stop) ;; *) echo 'Usage: usb-led-lab.sh start|stop' >&2; exit 2 ;; esac
if [ "$1" = stop ]; then
 lab_ssh 'sh -s' <<'STOP'
set -eu
nuci_home=/tmp/nuci-usbled-lab
[ -d "$nuci_home" ] || exit 0
pid="$(cat "$nuci_home/led.pid")"
case "$pid" in ''|*[!0-9]*) exit 1 ;; esac
[ "$(readlink "/proc/$pid/exe")" = /bin/busybox ]
[ "$(readlink "/proc/$pid/fd/3")" = /dev/uleds ]
kill "$pid"
sleep 1
[ ! -e /sys/class/leds/nuci-usb-led ]
rm -rf "$nuci_home"
echo 'Owned USB LED fixture removed'
STOP
 exit 0
fi
lab_ssh 'sh -s' <<'START'
set -eu
nuci_home=/tmp/nuci-usbled-lab
[ ! -e "$nuci_home" ]
[ -d /sys/bus/usb/devices/usb1 ]
[ -c /dev/uleds ]
mkdir -m 700 "$nuci_home"
ucode -e 'import {writefile} from "fs";let raw="nuci-usb-led";while(length(raw)<64)raw+="\u0000";writefile("/tmp/nuci-usbled-lab/control",raw+b64dec("/wAAAA=="));'
cat > "$nuci_home/led.sh" <<'LED'
#!/bin/sh
exec 3<>/dev/uleds
dd if=/tmp/nuci-usbled-lab/control bs=68 count=1 >&3 2>/dev/null
exec sleep 86400
LED
sh "$nuci_home/led.sh" > "$nuci_home/led.log" 2>&1 & echo $! > "$nuci_home/led.pid"
sleep 1
[ -e /sys/class/leds/nuci-usb-led/brightness ]
grep -q usbport /sys/class/leds/nuci-usb-led/trigger
echo 'USB LED fixture ready: kernel usbport trigger, LED max 255'
START
