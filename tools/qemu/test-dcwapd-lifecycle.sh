#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Exercise actual DCWAPD APK adoption/removal on the QEMU lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-dcwapd-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo "Build nuci-app-dcwapd with tools/sdk/build.sh first" >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_DCW_LIFECYCLE'
#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu
umask 077
nuci_life_dir="/tmp/nuci-dcw-lifecycle-$$"
nuci_filter_dir="/tmp/nuci-dcw-filters-$$"
mkdir -m 700 "$nuci_life_dir"
cp /etc/config/dcwapd "$nuci_life_dir/dcwapd"
cleanup_life() {
 [ ! -x /etc/init.d/nuci-dcwapd ] || /etc/init.d/nuci-dcwapd stop >/dev/null 2>&1 || true
 ubus call service delete '{"name":"dcwapd"}' >/dev/null 2>&1 || true
 /etc/init.d/dcwapd disable
 cp "$nuci_life_dir/dcwapd" /etc/config/dcwapd
 if ! apk info -e nuci-app-dcwapd >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-dcwapd-0.6.0-r1.apk >/dev/null; fi
 rm -rf "$nuci_filter_dir" "$nuci_life_dir"
}
trap cleanup_life EXIT
running() {
 /usr/bin/ucode -e 'import {connect} from "ubus";let b=connect(),s=b.call("service","list",{name:ARGV[0]})?.[ARGV[0]],yes=false;for(let k,v in s?.instances??{})if(v.running)yes=true;b.disconnect();exit(yes?0:1);' "$1"
}
hashes() {
 for file in dcwapd network wireless; do
  if [ -f "/etc/config/$file" ]; then sha256sum "/etc/config/$file"; else echo "absent /etc/config/$file"; fi
 done
 sha256sum /etc/init.d/dcwapd
}
for nuci_boot in 0 1; do
 for nuci_run in 0 1; do
  if apk info -e nuci-app-dcwapd >/dev/null 2>&1; then apk del nuci-app-dcwapd >/dev/null; fi
  ubus call service delete '{"name":"dcwapd"}' >/dev/null 2>&1 || true
  uci set dcwapd.general.enabled=1
  uci set "dcwapd.general.tmpdir=$nuci_filter_dir"
  /usr/bin/ucode -e 'import {cursor} from "uci";let c=cursor();c.foreach("dcwapd","channel-set",s=>c.set("dcwapd",s[".name"],"enabled","0"));c.commit("dcwapd");'
  uci commit dcwapd
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/dcwapd enable; else /etc/init.d/dcwapd disable; fi
  if [ "$nuci_run" = 1 ]; then
   # With every channel set disabled the native start function only launches
   # the daemon. Never call native Stop, including in fixture cleanup.
   /etc/init.d/dcwapd start >/dev/null
   nuci_attempt=0
   until running dcwapd; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  fi
  hashes > "$nuci_life_dir/before"
  apk add --allow-untrusted /tmp/nuci-app-dcwapd-0.6.0-r1.apk >/dev/null
  hashes > "$nuci_life_dir/after-add"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-add"
  ! /etc/init.d/dcwapd enabled
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/nuci-dcwapd enabled; else ! /etc/init.d/nuci-dcwapd enabled; fi
  if [ "$nuci_run" = 1 ]; then
   nuci_attempt=0
   until running nuci-dcwapd; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  else ! running nuci-dcwapd; fi
  ! running dcwapd
  apk del nuci-app-dcwapd >/dev/null
  hashes > "$nuci_life_dir/after-del"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-del"
  [ ! -e /etc/init.d/nuci-dcwapd ]
  [ ! -e /etc/nuci-dcwapd/enabled ]
  [ ! -e /tmp/nuci-dcwapd-generated.json ]
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/dcwapd enabled; else ! /etc/init.d/dcwapd enabled; fi
  ! running dcwapd
  /bin/mrmctl show | grep -q 'Filters: (Total Count 0)'
  echo "PASS boot=$nuci_boot running=$nuci_run: adopted; configuration and native init unchanged; original boot choice restored; controller and filters removed"
 done
done
NUCI_DCW_LIFECYCLE
