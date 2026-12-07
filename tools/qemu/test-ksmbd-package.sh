#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Native userspace/kernel state and private files survive UI APK changes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-ksmbd-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-ksmbd first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_KSMBD_LIFECYCLE'
set -eu
umask 077
nuci_home=/tmp/nuci-ksmbd-package
[ ! -e "$nuci_home" ]
! /etc/init.d/ksmbd running
mkdir -m 700 "$nuci_home"
cp -p /etc/config/ksmbd "$nuci_home/config"
cp -p /etc/ksmbd/ksmbd.conf.template "$nuci_home/template"
if [ -f /etc/ksmbd/ksmbdpwd.db ]; then cp -p /etc/ksmbd/ksmbdpwd.db "$nuci_home/pwddb"; else : > "$nuci_home/pwddb-absent"; fi
mkdir -m 700 "$nuci_home/share"
if /etc/init.d/ksmbd enabled; then : > "$nuci_home/was-enabled"; fi
cleanup() {
 /etc/init.d/ksmbd stop >/dev/null 2>&1 || true
 if [ -f "$nuci_home/was-enabled" ]; then /etc/init.d/ksmbd enable; else /etc/init.d/ksmbd disable; fi
 nuci_wait=0
 while pidof ksmbd.mountd >/dev/null; do nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || break; sleep 1; done
 cp -p "$nuci_home/config" /etc/config/ksmbd
 cp -p "$nuci_home/template" /etc/ksmbd/ksmbd.conf.template
 if [ -f "$nuci_home/pwddb" ]; then cp -p "$nuci_home/pwddb" /etc/ksmbd/ksmbdpwd.db; elif [ -f "$nuci_home/pwddb-absent" ]; then rm -f /etc/ksmbd/ksmbdpwd.db; fi
 apk info -e nuci-app-ksmbd >/dev/null 2>&1 || apk add --allow-untrusted /tmp/nuci-app-ksmbd-0.6.0-r1.apk >/dev/null
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
printf '%s\n%s\n' 'NuCI-package-fixture-1' 'NuCI-package-fixture-1' | /usr/sbin/ksmbd.adduser nobody > "$nuci_home/account.log" 2>&1
printf '\n# Owned package-preservation fixture\n' >> /etc/ksmbd/ksmbd.conf.template
cat > /etc/config/ksmbd <<'CONFIG'
config globals globals
 option interface 'lan'
 option workgroup 'NUCIPKG'
 option description 'NuCI package fixture'
config share owned
 option name 'NuCIPackage'
 option path '/tmp/nuci-ksmbd-package/share'
 option guest_ok 'no'
 option read_only 'yes'
CONFIG

wait_stopped() {
 nuci_wait=0
 while [ -n "$(ubus call service list '{"name":"ksmbd"}' | jsonfilter -e '@["ksmbd"].instances.*.pid' || true)" ]; do
  nuci_wait=$((nuci_wait+1)); [ "$nuci_wait" -le 10 ] || return 1; sleep 1
 done
}
for nuci_boot in 0 1; do
 for nuci_running in 0 1; do
  /etc/init.d/ksmbd stop >/dev/null 2>&1 || true
  wait_stopped
  if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/ksmbd enable; else /etc/init.d/ksmbd disable; fi
  if [ "$nuci_running" -eq 1 ]; then /etc/init.d/ksmbd start; sleep 1; /etc/init.d/ksmbd running; fi
  nuci_pid="$(ubus call service list '{"name":"ksmbd"}' | jsonfilter -e '@["ksmbd"].instances.*.pid' || true)"
  sha256sum /etc/config/ksmbd /etc/init.d/ksmbd /etc/ksmbd/ksmbd.conf.template /etc/ksmbd/ksmbdpwd.db /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd > "$nuci_home/before.sha"
  for nuci_action in remove install; do
   if [ "$nuci_action" = remove ]; then
    apk del nuci-app-ksmbd >/dev/null
    [ ! -f /usr/share/nuci/apps/ksmbd.json ]
    [ ! -f /usr/share/rpcd/ucode/nuci-ksmbd.uc ]
   else
    apk add --allow-untrusted /tmp/nuci-app-ksmbd-0.6.0-r1.apk >/dev/null
    ubus call nuci.ksmbd status >/dev/null
   fi
   if [ "$nuci_boot" -eq 1 ]; then /etc/init.d/ksmbd enabled; else ! /etc/init.d/ksmbd enabled; fi
   if [ "$nuci_running" -eq 1 ]; then /etc/init.d/ksmbd running; [ -d /sys/module/ksmbd ]; else ! /etc/init.d/ksmbd running; fi
   [ "$(ubus call service list '{"name":"ksmbd"}' | jsonfilter -e '@["ksmbd"].instances.*.pid' || true)" = "$nuci_pid" ]
   sha256sum -c "$nuci_home/before.sha" >/dev/null
  done
  echo "PASS boot=$nuci_boot running=$nuci_running: UI removal/install preserves native PID/boot/config/init, template, password database and core configuration"
 done
done
NUCI_KSMBD_LIFECYCLE
