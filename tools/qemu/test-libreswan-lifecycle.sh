#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Real native engine adoption/removal; requires libreswan-lab.sh peer.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_LIBRESWAN_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-libreswan-0.6.0-r1.apk"
[ -f "$nuci_apk" ]
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_LIBRESWAN_LIFECYCLE'
set -eu
umask 077
home=/tmp/nuci-libreswan-lifecycle
[ ! -e "$home" ]
[ -S /tmp/nuci-libreswan-lab/right/pluto.ctl ]
mkdir -m 700 "$home"
cp -p /etc/config/libreswan "$home/config"
cp /etc/nuci-libreswan/enabled "$home/native-enabled"
if /etc/init.d/nuci-libreswan enabled;then echo 1 > "$home/own-enabled";else echo 0 > "$home/own-enabled";fi
if /etc/init.d/nuci-libreswan running;then echo 1 > "$home/own-running";else echo 0 > "$home/own-running";fi
cleanup() {
 if [ -x /etc/init.d/nuci-libreswan ];then /etc/init.d/nuci-libreswan stop >/dev/null 2>&1 || true;fi
 /etc/init.d/ipsec stop >/dev/null 2>&1 || true
 cp -p "$home/config" /etc/config/libreswan
 if ! apk info -e nuci-app-libreswan >/dev/null 2>&1;then
  if [ "$(cat "$home/native-enabled")" = 1 ];then /etc/init.d/ipsec enable;else /etc/init.d/ipsec disable;fi
  apk add --allow-untrusted /tmp/nuci-app-libreswan-0.6.0-r1.apk >/dev/null
 else
  cp "$home/native-enabled" /etc/nuci-libreswan/enabled
 fi
 if [ "$(cat "$home/own-enabled")" = 1 ];then /etc/init.d/nuci-libreswan enable;else /etc/init.d/nuci-libreswan disable;fi
 if [ "$(cat "$home/own-running")" = 1 ];then /etc/init.d/nuci-libreswan start >/dev/null;fi
 rm -rf "$home"
}
trap cleanup EXIT INT TERM
wait_connected() {
 n=0
 while ! /usr/sbin/ipsec trafficstatus | grep -q '"nuci_life/';do n=$((n+1));[ "$n" -le 30 ] || return 1;sleep 1;done
 ping -I 198.18.241.1 -c 1 -W 3 198.18.242.1 >/dev/null
}
private_files() {
 ucode -e 'import {lstat} from "fs";for(let p in ["/tmp/nuci-libreswan-runtime","/tmp/nuci-libreswan-runtime/ipsec.conf","/tmp/nuci-libreswan-runtime/ipsec.secrets","/etc/config/libreswan"]){let s=lstat(p);if(!s||s.perm.group_read||s.perm.other_read)exit(1);}'
}
if /etc/init.d/nuci-libreswan running;then /etc/init.d/nuci-libreswan stop >/dev/null;fi
apk del nuci-app-libreswan >/dev/null
/etc/init.d/ipsec stop >/dev/null 2>&1 || true
uci set libreswan.nuci_modern=crypto_proposal
uci add_list libreswan.nuci_modern.encryption_algorithm=aes128
uci add_list libreswan.nuci_modern.hash_algorithm=sha256
uci add_list libreswan.nuci_modern.dh_group=modp2048
uci set libreswan.nuci_life=tunnel
uci set libreswan.nuci_life.auto=start
uci set libreswan.nuci_life.left=198.18.240.1
uci set libreswan.nuci_life.right=198.18.240.2
uci set libreswan.nuci_life.leftid=@nuci-left
uci set libreswan.nuci_life.rightid=@nuci-right
uci set libreswan.nuci_life.authby=secret
uci set libreswan.nuci_life.psk=nuci-lab-ipsec-key-not-for-production
uci set libreswan.nuci_life.ikev2=1
uci set libreswan.nuci_life.rekey=0
uci set libreswan.nuci_life.phase2=esp
uci add_list libreswan.nuci_life.leftsubnets=198.18.241.1/32
uci add_list libreswan.nuci_life.rightsubnets=198.18.242.1/32
uci add_list libreswan.nuci_life.ike=nuci_modern
uci add_list libreswan.nuci_life.phase2alg=nuci_modern
uci commit libreswan
sha256sum /etc/config/libreswan /etc/init.d/ipsec /etc/ipsec.conf /etc/ipsec.secrets /etc/ipsec.d/cert9.db /etc/ipsec.d/key4.db /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"
for boot in 0 1;do
 for active in 0 1;do
  /etc/init.d/ipsec stop >/dev/null 2>&1 || true
  if [ "$boot" = 1 ];then /etc/init.d/ipsec enable;else /etc/init.d/ipsec disable;fi
  if [ "$active" = 1 ];then /etc/init.d/ipsec start >/dev/null;wait_connected;fi
  for cycle in 1 2;do
   apk add --allow-untrusted /tmp/nuci-app-libreswan-0.6.0-r1.apk >/dev/null
   ! /etc/init.d/ipsec enabled
   [ "$(cat /etc/nuci-libreswan/enabled)" = "$boot" ]
   if [ "$boot" = 1 ];then /etc/init.d/nuci-libreswan enabled;else ! /etc/init.d/nuci-libreswan enabled;fi
   if [ "$active" = 1 ];then /etc/init.d/nuci-libreswan running;wait_connected;else ! /etc/init.d/nuci-libreswan running;fi
   private_files
   ubus call nuci.libreswan status >/dev/null
   sha256sum -c "$home/before.sha" >/dev/null
   apk del nuci-app-libreswan >/dev/null
   [ ! -e /etc/init.d/nuci-libreswan ]
   [ ! -e /etc/nuci-libreswan ]
   [ ! -e /tmp/nuci-libreswan-runtime ]
   ! nft list table inet nuci_libreswan >/dev/null 2>&1
   if [ "$boot" = 1 ];then /etc/init.d/ipsec enabled;else ! /etc/init.d/ipsec enabled;fi
   if [ "$active" = 1 ];then /etc/init.d/ipsec running;wait_connected;else ! /etc/init.d/ipsec running;fi
   sha256sum -c "$home/before.sha" >/dev/null
  done
  echo "PASS boot=$boot active=$active: private config, native adoption/transfer, encrypted peer traffic when active, boot restoration and config/NSS/core hashes preserved"
 done
done
NUCI_LIBRESWAN_LIFECYCLE
