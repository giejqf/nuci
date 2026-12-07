#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-travelmate removal/reinstallation preserves native config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_TRAVELMATE_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-travelmate-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_TRAVELMATE_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-travelmate-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cp -p /etc/config/travelmate "$home/config"
if /etc/init.d/travelmate enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi

cleanup() {
	/etc/init.d/travelmate stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/travelmate
	if ! apk info -e nuci-app-travelmate >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-travelmate-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/travelmate enable; else /etc/init.d/travelmate disable; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/travelmate stop >/dev/null 2>&1 || true
uci set travelmate.global.nuci_unknown='preserved'
uci commit travelmate

cfg_hash="$(sha256sum /etc/config/travelmate | awk '{print $1}')"
core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"

for cycle in 1 2; do
	apk del nuci-app-travelmate >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ ! -e /usr/share/nuci/apps/travelmate.json ]
	[ ! -e /usr/share/rpcd/ucode/nuci-travelmate.uc ]
	apk add --allow-untrusted /tmp/nuci-app-travelmate-0.6.0-r1.apk >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ -f /usr/share/nuci/apps/travelmate.json ]
	[ -f /usr/share/rpcd/ucode/nuci-travelmate.uc ]
	[ "$(sha256sum /etc/config/travelmate | awk '{print $1}')" = "$cfg_hash" ]
	[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
done
echo "PASS STOPPED: native travelmate config and hashes preserved across 2 cycles"
NUCI_TRAVELMATE_PACKAGE
