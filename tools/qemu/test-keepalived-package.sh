#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Native daemon/state must survive UI APK changes on an owned veth.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-keepalived-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-keepalived first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_KEEPALIVED_LIFECYCLE'
set -eu
umask 077
nuci_home=/tmp/nuci-keepalived-package
[ ! -e "$nuci_home" ]
! /etc/init.d/keepalived running
mkdir -m 700 "$nuci_home"
cp -p /etc/config/keepalived "$nuci_home/config"
if /etc/init.d/keepalived enabled; then : > "$nuci_home/was-enabled"; fi
cleanup() {
 /etc/init.d/keepalived stop >/dev/null 2>&1 || true
 if [ -f "$nuci_home/was-enabled" ]; then /etc/init.d/keepalived enable; else /etc/init.d/keepalived disable; fi
 nuci_wait=0
 while pidof keepalived >/dev/null; do nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || break; sleep 1; done
 cp -p "$nuci_home/config" /etc/config/keepalived
 ip link del nuci-kp-a >/dev/null 2>&1 || true
 apk info -e nuci-app-keepalived >/dev/null 2>&1 || apk add --allow-untrusted /tmp/nuci-app-keepalived-0.6.0-r1.apk >/dev/null
 rm -f /etc/keepalived/nuci-package-owned.conf /etc/keepalived/keys/nuci-package-key /etc/keepalived/scripts/nuci-package-script
 rm -rf /var/run/keepalived/NuCI_PACKAGE_INSTANCE "$nuci_home"
}
trap cleanup EXIT INT TERM
test ! -e /etc/keepalived/nuci-package-owned.conf
ubus call nuci.keepalived file_set '{"kind":"alternative","name":"nuci-package-owned.conf","text":"# Owned package fixture\n","revision":"absent"}' >/dev/null
ubus call nuci.keepalived file_set '{"kind":"key","name":"nuci-package-key","text":"owned-private-key-fixture","revision":"absent"}' >/dev/null
ubus call nuci.keepalived file_set '{"kind":"script","name":"nuci-package-script","text":"#!/bin/sh\nexit 0\n","revision":"absent"}' >/dev/null
ip link add nuci-kp-a type veth peer name nuci-kp-b
ip address add 198.18.241.1/24 dev nuci-kp-a
ip link set nuci-kp-a up
ip link set nuci-kp-b up
cat > /etc/config/keepalived <<'CONFIG'
config globals globals
 option enabled '1'
 option router_id 'NUCI_PACKAGE'
config ipaddress vip
 option name 'vip'
 option address '198.18.241.9/32'
 option device 'nuci-kp-a'
config vrrp_instance owned
 option name 'NuCI_PACKAGE'
 option interface 'nuci-kp-a'
 option virtual_router_id '233'
 option state 'BACKUP'
 option priority '100'
 option advert_int '1'
 list virtual_ipaddress 'vip'
CONFIG

wait_stopped() {
 nuci_wait=0
 while [ -n "$(ubus call service list '{"name":"keepalived"}' | jsonfilter -e '@["keepalived"].instances.*.pid' || true)" ]; do
  nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || return 1; sleep 1
 done
}
for nuci_boot in 0 1; do
 for nuci_running in 0 1; do
  /etc/init.d/keepalived stop >/dev/null 2>&1 || true
  wait_stopped
  if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/keepalived enable; else /etc/init.d/keepalived disable; fi
  if [ "$nuci_running" -eq 1 ]; then /etc/init.d/keepalived start; sleep 1; /etc/init.d/keepalived running; fi
  nuci_pid="$(ubus call service list '{"name":"keepalived"}' | jsonfilter -e '@["keepalived"].instances.*.pid' || true)"
  sha256sum /etc/config/keepalived /etc/init.d/keepalived /etc/keepalived.user /etc/keepalived/nuci-package-owned.conf /etc/keepalived/keys/nuci-package-key /etc/keepalived/scripts/nuci-package-script /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd > "$nuci_home/before.sha"
  for nuci_action in remove install; do
   if [ "$nuci_action" = remove ]; then
    apk del nuci-app-keepalived >/dev/null
    [ ! -f /usr/share/nuci/apps/keepalived.json ]
    [ ! -f /usr/share/rpcd/ucode/nuci-keepalived.uc ]
   else
    apk add --allow-untrusted /tmp/nuci-app-keepalived-0.6.0-r1.apk >/dev/null
    ubus call nuci.keepalived status >/dev/null
   fi
   if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/keepalived enabled; else ! /etc/init.d/keepalived enabled; fi
   if [ "$nuci_running" -eq 1 ]; then /etc/init.d/keepalived running; else ! /etc/init.d/keepalived running; fi
   [ "$(ubus call service list '{"name":"keepalived"}' | jsonfilter -e '@["keepalived"].instances.*.pid' || true)" = "$nuci_pid" ]
   sha256sum -c "$nuci_home/before.sha" >/dev/null
  done
  echo "PASS boot=$nuci_boot running=$nuci_running: UI removal/install preserves native PID/boot/config/init, user files and core configuration"
 done
done
NUCI_KEEPALIVED_LIFECYCLE
