#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Native daemon/state must survive UI APK changes on the isolated two-CPU lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_STORAGE_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-irqbalance-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-irqbalance first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_IRQ_LIFECYCLE'
set -eu
umask 077
nuci_home=/tmp/nuci-irqbalance-package
[ ! -e "$nuci_home" ]
[ "$(cat /sys/block/sda/size)" = 32768 ]
case "$(cat /sys/block/sda/device/model)" in 'QEMU HARDDISK'*) ;; *) exit 1 ;; esac
! /etc/init.d/irqbalance running
mkdir -m 700 "$nuci_home"
cp -p /etc/config/irqbalance "$nuci_home/config"
mkdir -m 700 "$nuci_home/affinity"
for path in /proc/irq/[0-9]*/smp_affinity; do irq="${path%/smp_affinity}"; irq="${irq##*/}"; cat "$path" > "$nuci_home/affinity/$irq"; done
if /etc/init.d/irqbalance enabled; then : > "$nuci_home/was-enabled"; fi
cleanup() {
 /etc/init.d/irqbalance stop >/dev/null 2>&1 || true
 if [ -f "$nuci_home/was-enabled" ]; then /etc/init.d/irqbalance enable; else /etc/init.d/irqbalance disable; fi
 nuci_wait=0
 while pidof irqbalance >/dev/null; do nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || break; sleep 1; done
 cp -p "$nuci_home/config" /etc/config/irqbalance
 for path in "$nuci_home/affinity/"[0-9]*; do irq="${path##*/}"; (cat "$path" > "/proc/irq/$irq/smp_affinity") 2>/dev/null || true; done
 apk info -e nuci-app-irqbalance >/dev/null 2>&1 || apk add --allow-untrusted /tmp/nuci-app-irqbalance-0.6.0-r1.apk >/dev/null
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
cat > /etc/config/irqbalance <<'CONFIG'
config irqbalance irqbalance
 option enabled '1'
 option deepestcache '1'
 option interval '1'
 option debug '0'
CONFIG

wait_stopped() {
 nuci_wait=0
 while [ -n "$(ubus call service list '{"name":"irqbalance"}' | jsonfilter -e '@["irqbalance"].instances.*.pid' || true)" ]; do
  nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || return 1; sleep 1
 done
}
for nuci_boot in 0 1; do
 for nuci_running in 0 1; do
  /etc/init.d/irqbalance stop >/dev/null 2>&1 || true
  wait_stopped
  if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/irqbalance enable; else /etc/init.d/irqbalance disable; fi
  if [ "$nuci_running" -eq 1 ]; then /etc/init.d/irqbalance start; sleep 1; /etc/init.d/irqbalance running; fi
  nuci_pid="$(ubus call service list '{"name":"irqbalance"}' | jsonfilter -e '@["irqbalance"].instances.*.pid' || true)"
  sha256sum /etc/config/irqbalance /etc/init.d/irqbalance /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd > "$nuci_home/before.sha"
  for nuci_action in remove install; do
   if [ "$nuci_action" = remove ]; then
    apk del nuci-app-irqbalance >/dev/null
    [ ! -f /usr/share/nuci/apps/irqbalance.json ]
    [ ! -f /usr/share/rpcd/ucode/nuci-irqbalance.uc ]
   else
    apk add --allow-untrusted /tmp/nuci-app-irqbalance-0.6.0-r1.apk >/dev/null
    ubus call nuci.irqbalance status >/dev/null
   fi
   if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/irqbalance enabled; else ! /etc/init.d/irqbalance enabled; fi
   if [ "$nuci_running" -eq 1 ]; then /etc/init.d/irqbalance running; else ! /etc/init.d/irqbalance running; fi
   [ "$(ubus call service list '{"name":"irqbalance"}' | jsonfilter -e '@["irqbalance"].instances.*.pid' || true)" = "$nuci_pid" ]
   sha256sum -c "$nuci_home/before.sha" >/dev/null
  done
  echo "PASS boot=$nuci_boot running=$nuci_running: UI removal/install preserves native PID/boot/config/init and core configuration"
 done
done
NUCI_IRQ_LIFECYCLE
