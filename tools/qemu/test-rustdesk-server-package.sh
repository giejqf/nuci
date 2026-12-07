#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-rustdesk-server removal/reinstallation preserves config conffile and core hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_RUSTDESK_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-rustdesk-server-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_RUSTDESK_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-rustdesk-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cp -p /etc/config/rustdesk-server "$home/config"

cleanup() {
	/etc/init.d/rustdesk-server stop >/dev/null 2>&1 || true
	if ! apk info -e nuci-app-rustdesk-server >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-rustdesk-server-0.6.0-r1.apk >/dev/null
	fi
	cp -p "$home/config" /etc/config/rustdesk-server
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

uci set rustdesk-server.@rustdesk-server[0].server_port='21199'
uci set rustdesk-server.@rustdesk-server[0].nuci_unknown='preserved'
uci commit rustdesk-server
cfg_hash="$(sha256sum /etc/config/rustdesk-server | awk '{print $1}')"
core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"

for cycle in 1 2; do
	apk del nuci-app-rustdesk-server >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ ! -e /usr/share/nuci/apps/rustdesk-server.json ]
	[ ! -e /usr/share/rpcd/ucode/nuci-rustdesk-server.uc ]
	apk add --allow-untrusted /tmp/nuci-app-rustdesk-server-0.6.0-r1.apk >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ -f /usr/share/nuci/apps/rustdesk-server.json ]
	[ -f /usr/share/rpcd/ucode/nuci-rustdesk-server.uc ]
	[ -x /etc/init.d/rustdesk-server ]
	[ "$(sha256sum /etc/config/rustdesk-server | awk '{print $1}')" = "$cfg_hash" ]
	[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
done
echo "PASS: rustdesk-server conffile and core hashes preserved across 2 remove/reinstall cycles"
NUCI_RUSTDESK_PACKAGE
