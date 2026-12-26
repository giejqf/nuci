#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Requires the private basicstation-lab.sh LNS fixture on the host.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_BASICSTATION_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-lorawan-basicstation-0.6.0-r1.apk"
lab_ssh 'sh -s' <<'NUCI_BASICSTATION_LIFECYCLE'
set -eu
umask 077
home=/tmp/nuci-basicstation-lifecycle
[ ! -e "$home" ]
[ ! -e /etc/nuci-basicstation/certificates/nuci-package.pem ]
mkdir -m 700 "$home"
cp -p /etc/config/basicstation "$home/config"
cp -p /etc/nuci-basicstation/native-boot "$home/native-boot"
if /etc/init.d/nuci-basicstation enabled;then echo 1 > "$home/own-boot";else echo 0 > "$home/own-boot";fi
if /etc/init.d/nuci-basicstation running;then echo 1 > "$home/own-active";else echo 0 > "$home/own-active";fi
if [ -d /tmp/basicstation ];then cp -pr /tmp/basicstation "$home/runtime";fi
if [ -d /etc/nuci-basicstation/certificates ];then echo 1 > "$home/cert-dir";else echo 0 > "$home/cert-dir";fi
cleanup() {
 if [ -f "$home/foreign.pid" ];then start-stop-daemon -K -p "$home/foreign.pid" -x /usr/bin/station >/dev/null 2>&1 || true;fi
 if [ -x /etc/init.d/nuci-basicstation ];then /etc/init.d/nuci-basicstation stop >/dev/null 2>&1 || true;fi
 /etc/init.d/basicstation stop >/dev/null 2>&1 || true
 cp -p "$home/config" /etc/config/basicstation
 rm -rf /tmp/basicstation
 if [ -d "$home/runtime" ];then cp -pr "$home/runtime" /tmp/basicstation;fi
 rm -f /etc/nuci-basicstation/certificates/nuci-package.pem
 if [ "$(cat "$home/cert-dir")" = 0 ];then rmdir /etc/nuci-basicstation/certificates 2>/dev/null || true;fi
 if ! apk info -e nuci-app-lorawan-basicstation >/dev/null 2>&1;then
  if [ "$(cat "$home/native-boot")" = 1 ];then /etc/init.d/basicstation enable;else /etc/init.d/basicstation disable;fi
  apk add --allow-untrusted /tmp/nuci-app-lorawan-basicstation-0.6.0-r1.apk >/dev/null
 fi
 cp -p "$home/native-boot" /etc/nuci-basicstation/native-boot
 if [ "$(cat "$home/own-boot")" = 1 ];then /etc/init.d/nuci-basicstation enable;else /etc/init.d/nuci-basicstation disable;fi
 if [ "$(cat "$home/own-active")" = 1 ];then /etc/init.d/nuci-basicstation start >/dev/null;fi
 rm -rf "$home"
}
trap cleanup EXIT INT TERM
reset_peer(){ wget -qO /dev/null http://10.0.2.2:8998/reset; }
wait_connected(){ n=0;while ! wget -qO- http://10.0.2.2:8998/events | grep -q '"msgtype":"version"';do n=$((n+1));[ "$n" -le 30 ] || return 1;sleep 1;done; }
private_files(){ ucode -e 'import {lstat,glob} from "fs";for(let p in ["/etc/config/basicstation","/tmp/basicstation",...(glob("/tmp/basicstation/*")??[])]){let s=lstat(p);if(s?.type=="file"&&(s.perm.other_read||s.perm.group_write||s.perm.other_write)||s?.type=="directory"&&(s.perm.group_exec||s.perm.other_exec))exit(1);}'; }
/etc/init.d/nuci-basicstation stop >/dev/null
apk del nuci-app-lorawan-basicstation >/dev/null
/etc/init.d/basicstation stop >/dev/null 2>&1 || true
uci set basicstation.auth.cred=tc
uci set basicstation.auth.mode=no
uci set basicstation.auth.addr=10.0.2.2
uci set basicstation.auth.port=8998
uci set basicstation.station.nuci_unknown=preserved
uci commit basicstation
mkdir -p /etc/nuci-basicstation/certificates
chmod 700 /etc/nuci-basicstation /etc/nuci-basicstation/certificates
printf '%s\n' '# Owned public certificate preservation canary' > /etc/nuci-basicstation/certificates/nuci-package.pem
sha256sum /etc/config/basicstation /etc/init.d/basicstation /usr/bin/station /etc/nuci-basicstation/certificates/nuci-package.pem /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"
for boot in 0 1;do
 for active in 0 1;do
  /etc/init.d/basicstation stop >/dev/null 2>&1 || true
  if [ "$boot" = 1 ];then /etc/init.d/basicstation enable;else /etc/init.d/basicstation disable;fi
  if [ "$active" = 1 ];then reset_peer;/etc/init.d/basicstation start >/dev/null;wait_connected;fi
  for cycle in 1 2;do
   reset_peer
   apk add --allow-untrusted /tmp/nuci-app-lorawan-basicstation-0.6.0-r1.apk >/dev/null
   ! /etc/init.d/basicstation enabled
   [ "$(cat /etc/nuci-basicstation/native-boot)" = "$boot" ]
   if [ "$boot" = 1 ];then /etc/init.d/nuci-basicstation enabled;else ! /etc/init.d/nuci-basicstation enabled;fi
   if [ "$active" = 1 ];then /etc/init.d/nuci-basicstation running;wait_connected;private_files;else ! /etc/init.d/nuci-basicstation running;fi
   sha256sum -c "$home/before.sha" >/dev/null
   reset_peer
   apk del nuci-app-lorawan-basicstation >/dev/null
   [ ! -e /etc/init.d/nuci-basicstation ]
   [ ! -e /etc/nuci-basicstation/native-boot ]
   if [ "$boot" = 1 ];then /etc/init.d/basicstation enabled;else ! /etc/init.d/basicstation enabled;fi
   if [ "$active" = 1 ];then /etc/init.d/basicstation running;wait_connected;private_files;else ! /etc/init.d/basicstation running;fi
   sha256sum -c "$home/before.sha" >/dev/null
  done
  echo "PASS boot=$boot active=$active: private native adapter, LNS exchange, boot restoration and config/certificate/init/binary/core hashes"
 done
done
/etc/init.d/basicstation stop >/dev/null
apk add --allow-untrusted /tmp/nuci-app-lorawan-basicstation-0.6.0-r1.apk >/dev/null
# Installing or upgrading the basicstation package starts the stock service again: Start takes over.
/etc/init.d/basicstation enable
/etc/init.d/basicstation start
/usr/libexec/nuci/basicstation-controller service start
if /etc/init.d/basicstation enabled || /etc/init.d/basicstation running; then
	echo 'The stock service is still there after Start' >&2
	exit 1
fi
/etc/init.d/nuci-basicstation running
/etc/init.d/nuci-basicstation stop >/dev/null
echo 'PASS restarted stock service: Start replaces it'
start-stop-daemon -S -b -m -p "$home/foreign.pid" -x /usr/bin/station -- --home /tmp/basicstation/ --force
sleep 1
kill -0 "$(cat "$home/foreign.pid")"
if /usr/libexec/nuci/basicstation-controller service start >/dev/null 2>&1;then echo 'Foreign engine was incorrectly accepted' >&2;exit 1;fi
if /usr/libexec/nuci/basicstation-controller adopt >/dev/null 2>&1;then echo 'Foreign engine was incorrectly adopted' >&2;exit 1;fi
kill -0 "$(cat "$home/foreign.pid")"
echo 'PASS foreign manual engine: start/adopt refuse it and preserve its PID'
NUCI_BASICSTATION_LIFECYCLE
