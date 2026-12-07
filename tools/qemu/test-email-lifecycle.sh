#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Exercise actual emailrelay APK adoption/removal on the QEMU lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-email-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo "Build nuci-app-email with tools/sdk/build.sh first" >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_EMAIL_LIFECYCLE'
#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu
umask 077
nuci_life_dir="/tmp/nuci-email-lifecycle-$$"
mkdir -m 700 "$nuci_life_dir"
cp /etc/config/emailrelay "$nuci_life_dir/emailrelay"
printf "synthetic-private-file\n" > "$nuci_life_dir/private-file"
cleanup_life() {
 [ ! -x /etc/init.d/nuci-emailrelay ] || /etc/init.d/nuci-emailrelay stop >/dev/null 2>&1 || true
 ubus call service delete '{"name":"emailrelay"}' >/dev/null 2>&1 || true
 /etc/init.d/emailrelay disable
 cp "$nuci_life_dir/emailrelay" /etc/config/emailrelay
 if ! apk info -e nuci-app-email >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-email-0.6.0-r1.apk >/dev/null; fi
 rm -rf "$nuci_life_dir"
}
trap cleanup_life EXIT
running() {
 /usr/bin/ucode -e 'import {connect} from "ubus";let b=connect(),s=b.call("service","list",{name:ARGV[0]})?.[ARGV[0]],yes=false;for(let k,v in s?.instances??{})if(v.running)yes=true;b.disconnect();exit(yes?0:1);' "$1"
}
hashes() {
 for file in emailrelay network firewall uhttpd; do
  if [ -f "/etc/config/$file" ]; then sha256sum "/etc/config/$file"; else echo "absent /etc/config/$file"; fi
 done
 sha256sum /etc/init.d/emailrelay "$nuci_life_dir/private-file"
}
for nuci_boot in 0 1; do
 for nuci_run in 0 1; do
  if apk info -e nuci-app-email >/dev/null 2>&1; then apk del nuci-app-email >/dev/null; fi
  ubus call service delete '{"name":"emailrelay"}' >/dev/null 2>&1 || true
  # One enabled section avoids the native disabled-section nesting defect.
  # It accepts mail on loopback only and has no forwarding destination.
  cat > /etc/config/emailrelay <<NUCI_EMAIL_CONFIG
config emailrelay 'lifecycle'
 option enabled '1'
 option mode 'server'
 option port '50225'
 list smtp_server_interface '127.0.0.1'
 option spool_dir '$nuci_life_dir/spool'
 option delivery_dir '$nuci_life_dir/spool/in'
NUCI_EMAIL_CONFIG
  mkdir -p "$nuci_life_dir/spool/in"
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/emailrelay enable; else /etc/init.d/emailrelay disable; fi
  if [ "$nuci_run" = 1 ]; then
   /etc/init.d/emailrelay start >/dev/null
   nuci_attempt=0
   until running emailrelay; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  fi
  hashes > "$nuci_life_dir/before"
  apk add --allow-untrusted /tmp/nuci-app-email-0.6.0-r1.apk >/dev/null
  hashes > "$nuci_life_dir/after-add"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-add"
  ! /etc/init.d/emailrelay enabled
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/nuci-emailrelay enabled; else ! /etc/init.d/nuci-emailrelay enabled; fi
  if [ "$nuci_run" = 1 ]; then
   nuci_attempt=0
   until running nuci-emailrelay; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  else ! running nuci-emailrelay; fi
  ! running emailrelay
  apk del nuci-app-email >/dev/null
  hashes > "$nuci_life_dir/after-del"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-del"
  [ ! -e /etc/init.d/nuci-emailrelay ]
  [ ! -e /etc/nuci-emailrelay/enabled ]
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/emailrelay enabled; else ! /etc/init.d/emailrelay enabled; fi
  ! running emailrelay
  echo "PASS boot=$nuci_boot running=$nuci_run: adopted; configuration and native init unchanged; original boot choice restored; controller removed"
 done
done
NUCI_EMAIL_LIFECYCLE
