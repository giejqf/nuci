#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# This UI owns no daemon/controller: APK changes preserve every native state.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-fwknopd-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-fwknopd first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_FWKNOP_LIFECYCLE'
set -eu
umask 077
nuci_home=/tmp/nuci-fwknop-package
[ ! -e "$nuci_home" ]
! /etc/init.d/fwknopd running
! iptables -S NUCI_FWKNOP_LIFE >/dev/null 2>&1
mkdir -m 700 "$nuci_home"
cp -p /etc/config/fwknopd "$nuci_home/config"
cp -p /etc/fwknop/access.conf "$nuci_home/access"
cp -p /etc/fwknop/fwknopd.conf "$nuci_home/native"
if /etc/init.d/fwknopd enabled; then : > "$nuci_home/was-enabled"; fi
if [ -d /var/etc/fwknop ]; then cp -Rp /var/etc/fwknop "$nuci_home/generated"; else : > "$nuci_home/generated-absent"; fi
if [ -d /var/run/fwknop ]; then cp -Rp /var/run/fwknop "$nuci_home/state"; else : > "$nuci_home/state-absent"; fi
cleanup() {
 /etc/init.d/fwknopd stop >/dev/null 2>&1 || true
 if [ -f "$nuci_home/was-enabled" ]; then /etc/init.d/fwknopd enable; else /etc/init.d/fwknopd disable; fi
 cp -p "$nuci_home/config" /etc/config/fwknopd
 cp -p "$nuci_home/access" /etc/fwknop/access.conf
 cp -p "$nuci_home/native" /etc/fwknop/fwknopd.conf
 if [ -f "$nuci_home/generated-absent" ]; then rm -rf /var/etc/fwknop; elif [ -d "$nuci_home/generated" ]; then rm -rf /var/etc/fwknop; cp -Rp "$nuci_home/generated" /var/etc/fwknop; fi
 if [ -f "$nuci_home/state-absent" ]; then rm -rf /var/run/fwknop; elif [ -d "$nuci_home/state" ]; then rm -rf /var/run/fwknop; cp -Rp "$nuci_home/state" /var/run/fwknop; fi
 apk info -e nuci-app-fwknopd >/dev/null 2>&1 || apk add --allow-untrusted /tmp/nuci-app-fwknopd-0.6.0-r1.apk >/dev/null
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
fwknopd --key-gen > "$nuci_home/keys"
cat > /etc/config/fwknopd <<'CONFIG'
config global main
 option uci_enabled '1'
config network link
config config server
 option PCAP_INTF 'lo'
 option ENABLE_IPT_FORWARDING 'N'
 option ENABLE_NAT_DNS 'N'
 option IPT_INPUT_ACCESS 'ACCEPT, filter, INPUT, 1, NUCI_FWKNOP_LIFE, 1'
config access test
 option SOURCE '127.0.0.1'
 option OPEN_PORTS 'tcp/48321'
 option REQUIRE_SOURCE_ADDRESS 'Y'
CONFIG
while read -r nuci_name nuci_value; do
 case "$nuci_name" in KEY_BASE64:|HMAC_KEY_BASE64:) printf " option %s '%s'\n" "${nuci_name%:}" "$nuci_value" >> /etc/config/fwknopd ;; esac
done < "$nuci_home/keys"
wait_stopped() {
 nuci_wait=0
 while [ -n "$(ubus call service list '{"name":"fwknopd"}' | jsonfilter -e '@.fwknopd.instances.*.pid' || true)" ]; do
  nuci_wait=$((nuci_wait + 1))
  [ "$nuci_wait" -le 10 ] || return 1
  sleep 1
 done
}
for nuci_boot in 0 1; do
 for nuci_running in 0 1; do
  /etc/init.d/fwknopd stop >/dev/null 2>&1 || true
  wait_stopped
  if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/fwknopd enable; else /etc/init.d/fwknopd disable; fi
  if [ "$nuci_running" -eq 1 ]; then /etc/init.d/fwknopd start; sleep 1; /etc/init.d/fwknopd running; fi
  nuci_pid="$(ubus call service list '{"name":"fwknopd"}' | jsonfilter -e '@.fwknopd.instances.*.pid' || true)"
  sha256sum /etc/config/fwknopd /etc/fwknop/access.conf /etc/fwknop/fwknopd.conf /etc/init.d/fwknopd /etc/config/network /etc/config/firewall /etc/config/uhttpd > "$nuci_home/before.sha"
  iptables -S > "$nuci_home/before.rules"
  for nuci_action in remove install; do
   if [ "$nuci_action" = remove ]; then
    apk del nuci-app-fwknopd >/dev/null
    [ ! -f /usr/share/nuci/apps/fwknopd.json ]
    [ ! -f /usr/share/rpcd/ucode/nuci-fwknopd.uc ]
    [ ! -f /etc/init.d/nuci-fwknopd ]
    if ubus call service list '{"name":"nuci-fwknopd"}' | jsonfilter -e '@["nuci-fwknopd"]' >/dev/null; then echo 'App reload marker was not removed'; exit 1; fi
   else
    apk add --allow-untrusted /tmp/nuci-app-fwknopd-0.6.0-r1.apk >/dev/null
    ubus call nuci.fwknopd status >/dev/null
   fi
   if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/fwknopd enabled; else ! /etc/init.d/fwknopd enabled; fi
   if [ "$nuci_running" -eq 1 ]; then /etc/init.d/fwknopd running; else ! /etc/init.d/fwknopd running; fi
   [ "$(ubus call service list '{"name":"fwknopd"}' | jsonfilter -e '@.fwknopd.instances.*.pid' || true)" = "$nuci_pid" ]
   sha256sum -c "$nuci_home/before.sha" >/dev/null
   iptables -S > "$nuci_home/after.rules"
   cmp "$nuci_home/before.rules" "$nuci_home/after.rules"
  done
  echo "PASS boot=$nuci_boot running=$nuci_running: APK removal/install preserves native PID, boot choice, configuration/init and firewall rules"
 done
done
NUCI_FWKNOP_LIFECYCLE
