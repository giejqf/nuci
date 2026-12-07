#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-wifihistory removal/reinstallation preserves history data and core system configs.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_WIFIHISTORY_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-wifihistory-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_WIFIHISTORY_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-wifihistory-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cleanup() {
	/etc/init.d/nuci-wifihistory stop >/dev/null 2>&1 || true
	if ! apk info -e nuci-app-wifihistory >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-wifihistory-0.6.0-r1.apk >/dev/null
	fi
	rm -f /var/lib/nuci-wifihistory/history.json
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/nuci-wifihistory stop >/dev/null 2>&1 || true
mkdir -p /var/lib/nuci-wifihistory
echo '{"AA:BB:CC:DD:EE:01":{"mac":"AA:BB:CC:DD:EE:01","last_seen":1700000000,"connected":false}}' > /var/lib/nuci-wifihistory/history.json
/usr/libexec/nuci/wifihistory-poll

hist_hash="$(sha256sum /var/lib/nuci-wifihistory/history.json | awk '{print $1}')"
core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"

for cycle in 1 2; do
	apk del nuci-app-wifihistory >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ ! -e /usr/share/nuci/apps/wifihistory.json ]
	[ ! -e /usr/share/rpcd/ucode/nuci-wifihistory.uc ]
	[ ! -e /etc/init.d/nuci-wifihistory ]
	[ "$(sha256sum /var/lib/nuci-wifihistory/history.json | awk '{print $1}')" = "$hist_hash" ]
	apk add --allow-untrusted /tmp/nuci-app-wifihistory-0.6.0-r1.apk >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ -f /usr/share/nuci/apps/wifihistory.json ]
	[ -f /usr/share/rpcd/ucode/nuci-wifihistory.uc ]
	[ -x /etc/init.d/nuci-wifihistory ]
	[ -x /usr/libexec/nuci/wifihistory-poll ]
	[ "$(sha256sum /var/lib/nuci-wifihistory/history.json | awk '{print $1}')" = "$hist_hash" ]
	[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
done
echo "PASS: history file and core system hashes preserved across 2 cycles"
NUCI_WIFIHISTORY_PACKAGE
