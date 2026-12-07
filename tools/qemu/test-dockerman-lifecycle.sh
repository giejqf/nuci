#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Exercise actual Docker APK adoption/removal on the QEMU lab.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-dockerman-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo "Build nuci-app-dockerman with tools/sdk/build.sh first" >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_DOCKER_LIFECYCLE'
#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
set -eu
umask 077
nuci_life_dir="/tmp/nuci-docker-lifecycle-$$"
mkdir -m 700 "$nuci_life_dir"
cp /etc/config/dockerd "$nuci_life_dir/dockerd"
[ ! -f /etc/config/nuci_docker ] || cp /etc/config/nuci_docker "$nuci_life_dir/nuci_docker"
cleanup_life() {
 [ ! -x /etc/init.d/nuci-dockerd ] || /etc/init.d/nuci-dockerd stop >/dev/null 2>&1 || true
 ubus call service delete '{"name":"dockerd"}' >/dev/null 2>&1 || true
 /etc/init.d/dockerd disable
 cp "$nuci_life_dir/dockerd" /etc/config/dockerd
 if ! apk info -e nuci-app-dockerman >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-dockerman-0.6.0-r1.apk >/dev/null; fi
 [ ! -f "$nuci_life_dir/nuci_docker" ] || cp "$nuci_life_dir/nuci_docker" /etc/config/nuci_docker
 rm -rf "$nuci_life_dir"
}
trap cleanup_life EXIT
running() {
 /usr/bin/ucode -e 'import {connect} from "ubus";let b=connect(),s=b.call("service","list",{name:ARGV[0]})?.[ARGV[0]],yes=false;for(let k,v in s?.instances??{})if(v.running)yes=true;b.disconnect();exit(yes?0:1);' "$1"
}
hashes() {
 for file in dockerd network firewall; do
  if [ -f "/etc/config/$file" ]; then sha256sum "/etc/config/$file"; else echo "absent /etc/config/$file"; fi
 done
 sha256sum /etc/init.d/dockerd
}
for nuci_boot in 0 1; do
 for nuci_run in 0 1; do
  if apk info -e nuci-app-dockerman >/dev/null 2>&1; then apk del nuci-app-dockerman >/dev/null; fi
  ubus call service delete '{"name":"dockerd"}' >/dev/null 2>&1 || true
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/dockerd enable; else /etc/init.d/dockerd disable; fi
  if [ "$nuci_run" = 1 ]; then
   # Normal native start retains its generator but does not call boot/uciadd.
   /etc/init.d/dockerd start >/dev/null
   nuci_attempt=0
   until running dockerd; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  fi
  hashes > "$nuci_life_dir/before"
  apk add --allow-untrusted /tmp/nuci-app-dockerman-0.6.0-r1.apk >/dev/null
  hashes > "$nuci_life_dir/after-add"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-add"
  ! /etc/init.d/dockerd enabled
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/nuci-dockerd enabled; else ! /etc/init.d/nuci-dockerd enabled; fi
  if [ "$nuci_run" = 1 ]; then
   nuci_attempt=0
   until running nuci-dockerd; do nuci_attempt=$((nuci_attempt+1)); [ "$nuci_attempt" -lt 10 ]; sleep 1; done
  else ! running nuci-dockerd; fi
  ! running dockerd
  apk del nuci-app-dockerman >/dev/null
  hashes > "$nuci_life_dir/after-del"
  cmp "$nuci_life_dir/before" "$nuci_life_dir/after-del"
  [ ! -e /etc/init.d/nuci-dockerd ]
  [ ! -e /etc/nuci-dockerd/enabled ]
  if [ "$nuci_boot" = 1 ]; then /etc/init.d/dockerd enabled; else ! /etc/init.d/dockerd enabled; fi
  ! running dockerd
  echo "PASS boot=$nuci_boot running=$nuci_run: adopted; configuration and native init unchanged; original boot choice restored; controller removed"
 done
done
NUCI_DOCKER_LIFECYCLE
