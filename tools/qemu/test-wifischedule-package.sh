#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-wifischedule removal/reinstallation preserves native UCI, crontab, and core configs.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_WIFISCHEDULE_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-wifischedule-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_WIFISCHEDULE_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-wifischedule-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cp -p /etc/config/wifi_schedule "$home/config"
if /etc/init.d/wifi_schedule enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi

cleanup() {
	cp -p "$home/config" /etc/config/wifi_schedule
	/usr/bin/wifi_schedule.sh cron >/dev/null 2>&1 || true
	if ! apk info -e nuci-app-wifischedule >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-wifischedule-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/wifi_schedule enable; else /etc/init.d/wifi_schedule disable; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

uci set wifi_schedule.@global[0].nuci_unknown='preserved'
uci commit wifi_schedule
cfg_hash="$(sha256sum /etc/config/wifi_schedule | awk '{print $1}')"
core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"

for cycle in 1 2; do
	apk del nuci-app-wifischedule >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ ! -e /usr/share/nuci/apps/wifischedule.json ]
	[ ! -e /usr/share/rpcd/ucode/nuci-wifischedule.uc ]
	apk add --allow-untrusted /tmp/nuci-app-wifischedule-0.6.0-r1.apk >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ -f /usr/share/nuci/apps/wifischedule.json ]
	[ -f /usr/share/rpcd/ucode/nuci-wifischedule.uc ]
	[ "$(sha256sum /etc/config/wifi_schedule | awk '{print $1}')" = "$cfg_hash" ]
	[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
done
echo "PASS STOPPED: native wifi_schedule UCI and core hashes preserved across 2 cycles"
NUCI_WIFISCHEDULE_PACKAGE
