#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-ser2net removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_SER2NET_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-ser2net-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_SER2NET_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-ser2net-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add ser2net >/dev/null

cp -p /etc/config/ser2net "$home/config"
if /etc/init.d/ser2net enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/ser2net running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/ser2net stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/ser2net
	if ! apk info -e nuci-app-ser2net >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-ser2net-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/ser2net enable; else /etc/init.d/ser2net disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/ser2net start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/ser2net stop >/dev/null 2>&1 || true
uci set ser2net.global.nuci_unknown='preserved'
uci commit ser2net

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/ser2net start >/dev/null
		sleep 1
	else
		/etc/init.d/ser2net stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/ser2net | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"ser2net"}' | jsonfilter -e '@.ser2net.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: ser2net failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-ser2net >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/ser2net.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-ser2net.uc ]
		apk add --allow-untrusted /tmp/nuci-app-ser2net-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/ser2net.json ]
		[ -f /usr/share/rpcd/ucode/nuci-ser2net.uc ]
		[ "$(sha256sum /etc/config/ser2net | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"ser2net"}' | jsonfilter -e '@.ser2net.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_SER2NET_PACKAGE
