#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Exercise actual eoip APK adoption/removal on the QEMU lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_EOIP_SSH_PORT:-$NUCI_SSH_PORT}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-eoip-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo "Build nuci-app-eoip with tools/sdk/build.sh first" >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_EOIP_LIFECYCLE'
#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu
umask 077
nuci_life_dir="/tmp/nuci-eoip-lifecycle-$$"
mkdir -m 700 "$nuci_life_dir"
cp /etc/config/eoip "$nuci_life_dir/eoip"
printf "synthetic-private-file\n" > "$nuci_life_dir/private-file"
cleanup_life() {
 [ ! -x /etc/init.d/nuci-eoip ] || /etc/init.d/nuci-eoip stop >/dev/null 2>&1 || true
 /etc/init.d/eoip stop >/dev/null 2>&1 || true
 /etc/init.d/eoip disable
 cp "$nuci_life_dir/eoip" /etc/config/eoip
 if ! apk info -e nuci-app-eoip >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-eoip-0.6.0-r1.apk >/dev/null; fi
 rm -rf "$nuci_life_dir"
}
trap cleanup_life EXIT
running() {
 if [ "$1" = eoip ]; then /usr/bin/ucode -e 'import {readfile,readlink} from "fs";let p=trim(readfile("/var/run/eoip-eoip.cfg")??"");if(!match(p,/^[0-9]+$/))exit(1);let a=split(readfile("/proc/"+p+"/cmdline")??"","\u0000");exit(a[0]=="/usr/bin/eoip"&&a[1]=="/etc/eoip.cfg"&&readlink("/proc/"+p+"/exe")=="/usr/bin/eoip"?0:1);'; return; fi
 /usr/bin/ucode -e 'import {connect} from "ubus";let b=connect(),s=b.call("service","list",{name:ARGV[0]})?.[ARGV[0]],yes=false;for(let k,v in s?.instances??{})if(v.running)yes=true;b.disconnect();exit(yes?0:1);' "$1"
}
hashes() {
 for file in eoip network firewall uhttpd; do
  if [ -f "/etc/config/$file" ]; then sha256sum "/etc/config/$file"; else echo "absent /etc/config/$file"; fi
 done
 if [ -f /etc/eoip.cfg ]; then sha256sum /etc/eoip.cfg; fi
 sha256sum /etc/init.d/eoip "$nuci_life_dir/private-file"
}
for nuci_boot in 0 1; do
 for nuci_run in 0 1; do
  if apk info -e nuci-app-eoip >/dev/null 2>&1; then apk del nuci-app-eoip >/dev/null; fi
  /etc/init.d/eoip stop >/dev/null 2>&1 || true
  cat > /etc/config/eoip <<NUCI_EOIP_CONFIG
config eoip 'lifecycle'
 option enabled '1'
 option name '993'
 option idtun '2310'
 option dst '127.0.0.1'
 option dynamic '0'
 list vlan '100'
NUCI_EOIP_CONFIG
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/eoip enable; else /etc/init.d/eoip disable; fi
  if [ "$nuci_run" = 1 ]; then
   /etc/init.d/eoip start >/dev/null
   nuci_attempt=0
   until running eoip; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
   # Let the native generated after-start script finish before hashing configuration.
   sleep 3
  fi
  hashes > "$nuci_life_dir/before"
  apk add --allow-untrusted /tmp/nuci-app-eoip-0.6.0-r1.apk >/dev/null
  hashes > "$nuci_life_dir/after-add"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-add"
  ! /etc/init.d/eoip enabled
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/nuci-eoip enabled; else ! /etc/init.d/nuci-eoip enabled; fi
  if [ "$nuci_run" = 1 ]; then
   nuci_attempt=0
   until /usr/libexec/nuci/eoip-controller identity >/dev/null; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  else ! running nuci-eoip; fi
  ! running eoip
  apk del nuci-app-eoip >/dev/null
  hashes > "$nuci_life_dir/after-del"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-del"
  [ ! -e /etc/init.d/nuci-eoip ]
  [ ! -e /etc/nuci-eoip/enabled ]
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/eoip enabled; else ! /etc/init.d/eoip enabled; fi
  ! running eoip
  echo "PASS boot=$nuci_boot running=$nuci_run: adopted; configuration and native init unchanged; original boot choice restored; controller removed"
 done
done
NUCI_EOIP_LIFECYCLE
