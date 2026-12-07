#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Exercise actual dump1090 APK adoption/removal on the QEMU lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-dump1090-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo "Build nuci-app-dump1090 with tools/sdk/build.sh first" >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_D1090_LIFECYCLE'
#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu
umask 077
nuci_life_dir="/tmp/nuci-d1090-lifecycle-$$"
mkdir -m 700 "$nuci_life_dir"
cp /etc/config/dump1090 "$nuci_life_dir/dump1090"
cleanup_life() {
 [ ! -x /etc/init.d/nuci-dump1090 ] || /etc/init.d/nuci-dump1090 stop >/dev/null 2>&1 || true
 ubus call service delete '{"name":"dump1090"}' >/dev/null 2>&1 || true
 /etc/init.d/dump1090 disable
 cp "$nuci_life_dir/dump1090" /etc/config/dump1090
 if ! apk info -e nuci-app-dump1090 >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-dump1090-0.6.0-r1.apk >/dev/null; fi
 rm -rf "$nuci_life_dir"
}
trap cleanup_life EXIT
running() {
 /usr/bin/ucode -e 'import {connect} from "ubus";let b=connect(),s=b.call("service","list",{name:ARGV[0]})?.[ARGV[0]],yes=false;for(let k,v in s?.instances??{})if(v.running)yes=true;b.disconnect();exit(yes?0:1);' "$1"
}
hashes() {
 for file in dump1090 network firewall uhttpd; do
  if [ -f "/etc/config/$file" ]; then sha256sum "/etc/config/$file"; else echo "absent /etc/config/$file"; fi
 done
 sha256sum /etc/init.d/dump1090
}
for nuci_boot in 0 1; do
 for nuci_run in 0 1; do
  if apk info -e nuci-app-dump1090 >/dev/null 2>&1; then apk del nuci-app-dump1090 >/dev/null; fi
  ubus call service delete '{"name":"dump1090"}' >/dev/null 2>&1 || true
  # The native script can run only after its unsupported default HTTP flag
  # has been removed. This fixture uses network-only decoding, never a radio.
  uci set dump1090.main.disabled=0
  uci set dump1090.main.respawn=0
  uci set dump1090.main.net_only=1
  uci set dump1090.main.net_bind_address=127.0.0.1
  uci set dump1090.main.net_ri_port=49201
  uci set dump1090.main.net_ro_port=0
  uci set dump1090.main.net_sbs_port=0
  uci set dump1090.main.net_bi_port=0
  uci set dump1090.main.net_bo_port=0
  uci set "dump1090.main.write_json=$nuci_life_dir/reports"
  uci -q delete dump1090.main.html_dir || true
  uci commit dump1090
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/dump1090 enable; else /etc/init.d/dump1090 disable; fi
  if [ "$nuci_run" = 1 ]; then
   # The fixture removes only the invalid native HTML argument.
   /etc/init.d/dump1090 start >/dev/null
   nuci_attempt=0
   until running dump1090; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  fi
  hashes > "$nuci_life_dir/before"
  apk add --allow-untrusted /tmp/nuci-app-dump1090-0.6.0-r1.apk >/dev/null
  hashes > "$nuci_life_dir/after-add"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-add"
  ! /etc/init.d/dump1090 enabled
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/nuci-dump1090 enabled; else ! /etc/init.d/nuci-dump1090 enabled; fi
  if [ "$nuci_run" = 1 ]; then
   nuci_attempt=0
   until running nuci-dump1090; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  else ! running nuci-dump1090; fi
  ! running dump1090
  apk del nuci-app-dump1090 >/dev/null
  hashes > "$nuci_life_dir/after-del"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-del"
  [ ! -e /etc/init.d/nuci-dump1090 ]
  [ ! -e /etc/nuci-dump1090/enabled ]
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/dump1090 enabled; else ! /etc/init.d/dump1090 enabled; fi
  ! running dump1090
  echo "PASS boot=$nuci_boot running=$nuci_run: adopted; configuration and native init unchanged; original boot choice restored; controller removed"
 done
done
NUCI_D1090_LIFECYCLE
