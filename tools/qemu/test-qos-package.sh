#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-qos and nuci-app-qos-legacy preserve native qos config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_QOS_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-qos-0.6.0-r1.apk"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-qos-legacy-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_QOS_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-qos-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add qos-scripts >/dev/null
cp -p /etc/config/qos "$home/config"

cleanup() {
	cp -p "$home/config" /etc/config/qos
	if ! apk info -e nuci-app-qos >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-qos-0.6.0-r1.apk >/dev/null
	fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

uci set qos.wan.nuci_unknown='preserved'
uci commit qos

sha256sum /etc/config/qos /etc/init.d/qos /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

for cycle in 1 2; do
	apk del nuci-app-qos-legacy nuci-app-qos >/dev/null 2>&1 || apk del nuci-app-qos >/dev/null
	[ ! -e /usr/share/nuci/apps/qos.json ]
	sha256sum -c "$home/before.sha" >/dev/null

	apk add --allow-untrusted /tmp/nuci-app-qos-0.6.0-r1.apk /tmp/nuci-app-qos-legacy-0.6.0-r1.apk >/dev/null
	[ -f /usr/share/nuci/apps/qos.json ]
	apk info -e nuci-app-qos-legacy >/dev/null
	sha256sum -c "$home/before.sha" >/dev/null
done
echo "PASS: native qos config, hashes, and qos-legacy compatibility package preserved across 2 cycles"
NUCI_QOS_PACKAGE
