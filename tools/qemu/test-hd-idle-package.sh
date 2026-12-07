#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Native daemon/state must survive UI APK changes on the isolated SCSI lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_STORAGE_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-hd-idle-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-hd-idle first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_HD_LIFECYCLE'
set -eu
umask 077
nuci_home=/tmp/nuci-hdidle-package
[ ! -e "$nuci_home" ]
[ "$(cat /sys/block/sda/size)" = 32768 ]
case "$(cat /sys/block/sda/device/model)" in 'QEMU HARDDISK'*) ;; *) exit 1 ;; esac
! /etc/init.d/hd-idle running
mkdir -m 700 "$nuci_home"
cp -p /etc/config/hd-idle "$nuci_home/config"
if /etc/init.d/hd-idle enabled; then : > "$nuci_home/was-enabled"; fi
cleanup() {
 /etc/init.d/hd-idle stop >/dev/null 2>&1 || true
 if [ -f "$nuci_home/was-enabled" ]; then /etc/init.d/hd-idle enable; else /etc/init.d/hd-idle disable; fi
 cp -p "$nuci_home/config" /etc/config/hd-idle
 apk info -e nuci-app-hd-idle >/dev/null 2>&1 || apk add --allow-untrusted /tmp/nuci-app-hd-idle-0.6.0-r1.apk >/dev/null
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
cat > /etc/config/hd-idle <<'CONFIG'
config hd-idle test
 option disk 'sda'
 option enabled '1'
 option idle_time_interval '1'
 option idle_time_unit 'days'
CONFIG
wait_stopped() {
 nuci_wait=0
 while [ -n "$(ubus call service list '{"name":"hd-idle"}' | jsonfilter -e '@["hd-idle"].instances.*.pid' || true)" ]; do
  nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || return 1; sleep 1
 done
}
for nuci_boot in 0 1; do
 for nuci_running in 0 1; do
  /etc/init.d/hd-idle stop >/dev/null 2>&1 || true
  wait_stopped
  if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/hd-idle enable; else /etc/init.d/hd-idle disable; fi
  if [ "$nuci_running" -eq 1 ]; then /etc/init.d/hd-idle start; sleep 1; /etc/init.d/hd-idle running; fi
  nuci_pid="$(ubus call service list '{"name":"hd-idle"}' | jsonfilter -e '@["hd-idle"].instances.*.pid' || true)"
  sha256sum /etc/config/hd-idle /etc/init.d/hd-idle /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd > "$nuci_home/before.sha"
  for nuci_action in remove install; do
   if [ "$nuci_action" = remove ]; then
    apk del nuci-app-hd-idle >/dev/null
    [ ! -f /usr/share/nuci/apps/hd-idle.json ]
    [ ! -f /usr/share/rpcd/ucode/nuci-hd-idle.uc ]
   else
    apk add --allow-untrusted /tmp/nuci-app-hd-idle-0.6.0-r1.apk >/dev/null
    ubus call nuci.hd-idle status >/dev/null
   fi
   if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/hd-idle enabled; else ! /etc/init.d/hd-idle enabled; fi
   if [ "$nuci_running" -eq 1 ]; then /etc/init.d/hd-idle running; else ! /etc/init.d/hd-idle running; fi
   [ "$(ubus call service list '{"name":"hd-idle"}' | jsonfilter -e '@["hd-idle"].instances.*.pid' || true)" = "$nuci_pid" ]
   sha256sum -c "$nuci_home/before.sha" >/dev/null
  done
  echo "PASS boot=$nuci_boot running=$nuci_running: UI removal/install preserves native PID/boot/config/init and core configuration"
 done
done
NUCI_HD_LIFECYCLE
