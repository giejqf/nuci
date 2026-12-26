#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-strongswan-swanctl removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_STRONGSWAN_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-strongswan-swanctl-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_STRONGSWAN_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-strongswan-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

# The backend stays when the app goes: apk removes what nothing else asks for.
apk add strongswan-default strongswan-swanctl strongswan-mod-kdf strongswan-mod-gcm \
	strongswan-mod-curve25519 swanmon >/dev/null

cp -p /etc/config/ipsec "$home/config"
if /etc/init.d/swanctl enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/swanctl running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/swanctl stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/ipsec
	if ! apk info -e nuci-app-strongswan-swanctl >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-strongswan-swanctl-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/swanctl enable; else /etc/init.d/swanctl disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/swanctl start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/swanctl stop >/dev/null 2>&1 || true
cat > /etc/config/ipsec <<'EOF'
config ipsec 'main'
	option debug '0'
	option nuci_unknown 'preserved'
EOF

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/swanctl start >/dev/null
		sleep 2
	else
		/etc/init.d/swanctl stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/ipsec | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"swanctl"}' | jsonfilter -e '@.swanctl.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: swanctl failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-strongswan-swanctl >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/strongswan-swanctl.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-strongswan-swanctl.uc ]
		apk add --allow-untrusted /tmp/nuci-app-strongswan-swanctl-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/strongswan-swanctl.json ]
		[ -f /usr/share/rpcd/ucode/nuci-strongswan-swanctl.uc ]
		/etc/init.d/nuci-swanctl enabled
		# swanctl.conf holds the keys: only root gets at it.
		[ "$(ls -ld /var/swanctl | cut -c1-10)" = "drwx------" ]
		[ "$(sha256sum /etc/config/ipsec | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"swanctl"}' | jsonfilter -e '@.swanctl.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_STRONGSWAN_PACKAGE
