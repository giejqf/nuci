#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# UI package installation/removal must leave the native LLDP daemon untouched.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_LLDPD_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-lldpd-0.6.0-r1.apk"
lab_ssh 'sh -s' <<'NUCI_LLDP_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-lldpd-package
[ ! -e "$home" ]
[ ! -e /etc/lldpd.d/nuci-package.conf ]
[ -S /tmp/nuci-lldpd-lab/peer.socket ]
mkdir -m 700 "$home"
cp -p /etc/config/lldpd "$home/config"
if /etc/init.d/lldpd enabled;then echo 1 > "$home/boot";else echo 0 > "$home/boot";fi
if /etc/init.d/lldpd running;then echo 1 > "$home/active";else echo 0 > "$home/active";fi
cleanup() {
 /etc/init.d/lldpd stop >/dev/null 2>&1 || true
 cp -p "$home/config" /etc/config/lldpd
 rm -f /etc/lldpd.d/nuci-package.conf
 if ! apk info -e nuci-app-lldpd >/dev/null 2>&1;then apk add --allow-untrusted /tmp/nuci-app-lldpd-0.6.0-r1.apk >/dev/null;fi
 if [ "$(cat "$home/boot")" = 1 ];then /etc/init.d/lldpd enable;else /etc/init.d/lldpd disable;fi
 if [ "$(cat "$home/active")" = 1 ];then /etc/init.d/lldpd start >/dev/null;fi
 rm -rf "$home"
}
trap cleanup EXIT INT TERM
/etc/init.d/lldpd stop >/dev/null
uci -q delete lldpd.config.interface || true
uci add_list lldpd.config.interface=nuci-lld-left
uci set lldpd.config.lldp_tx_interval=1
uci set lldpd.config.nuci_unknown=preserved
uci commit lldpd
printf '%s\n' '# NuCI package preservation canary' > /etc/lldpd.d/nuci-package.conf
sha256sum /etc/config/lldpd /etc/init.d/lldpd /usr/sbin/lldpd /usr/sbin/lldpcli /etc/lldpd.d/nuci-package.conf /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"
for active in 0 1;do
 if [ "$active" = 1 ];then /etc/init.d/lldpd enable;/etc/init.d/lldpd start >/dev/null;else /etc/init.d/lldpd disable;fi
 for cycle in 1 2;do
  if [ "$active" = 1 ];then
   n=0
   while ! lldpcli -f json0 show neighbors details | grep -q 'NuCI LLDP Peer';do n=$((n+1));[ "$n" -le 30 ] || exit 1;sleep 1;done
   ubus call service list '{"name":"lldpd"}' | jsonfilter -e '@.lldpd.instances.instance1.pid' > "$home/pid"
  fi
  apk del nuci-app-lldpd >/dev/null
  [ ! -e /usr/share/nuci/apps/lldpd.json ]
  [ ! -e /usr/share/rpcd/ucode/nuci-lldpd.uc ]
  sha256sum -c "$home/before.sha" >/dev/null
  if [ "$active" = 1 ];then
   /etc/init.d/lldpd running
   ubus call service list '{"name":"lldpd"}' | jsonfilter -e '@.lldpd.instances.instance1.pid' > "$home/current-pid";cmp "$home/current-pid" "$home/pid"
   kill -0 "$(cat "$home/pid")"
   /etc/init.d/lldpd enabled
   lldpcli -f json0 show neighbors details | grep -q 'NuCI LLDP Peer'
  else ! /etc/init.d/lldpd running;! /etc/init.d/lldpd enabled;fi
  apk add --allow-untrusted /tmp/nuci-app-lldpd-0.6.0-r1.apk >/dev/null
  ubus call nuci.lldpd status > "$home/status.json"
  [ "$(jsonfilter -i "$home/status.json" -e '@.running')" = "$( [ "$active" = 1 ] && echo true || echo false )" ]
  if [ "$active" = 1 ];then ubus call service list '{"name":"lldpd"}' | jsonfilter -e '@.lldpd.instances.instance1.pid' > "$home/current-pid";cmp "$home/current-pid" "$home/pid";lldpcli -f json0 show neighbors details | grep -q 'NuCI LLDP Peer';else ! /etc/init.d/lldpd running;fi
  sha256sum -c "$home/before.sha" >/dev/null
  echo "PASS active=$active cycle=$cycle: native PID/discovery, boot, config/includes/binaries and core hashes preserved"
 done
 /etc/init.d/lldpd stop >/dev/null
 done
NUCI_LLDP_PACKAGE
