#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-tinyproxy removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_TINYPROXY_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-tinyproxy-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_TINYPROXY_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-tinyproxy-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cp -p /etc/config/tinyproxy "$home/config"
if /etc/init.d/tinyproxy enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/tinyproxy running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/tinyproxy
	if ! apk info -e nuci-app-tinyproxy >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-tinyproxy-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/tinyproxy enable; else /etc/init.d/tinyproxy disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/tinyproxy start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true
uci set tinyproxy.@tinyproxy[0].enabled='1'
uci set tinyproxy.@tinyproxy[0].nuci_unknown='preserved'
uci commit tinyproxy

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/tinyproxy start >/dev/null
		sleep 2
	else
		/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/tinyproxy | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"tinyproxy"}' | jsonfilter -e '@.tinyproxy.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: tinyproxy failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-tinyproxy >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/tinyproxy.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-tinyproxy.uc ]
		apk add --allow-untrusted /tmp/nuci-app-tinyproxy-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/tinyproxy.json ]
		[ -f /usr/share/rpcd/ucode/nuci-tinyproxy.uc ]
		[ "$(sha256sum /etc/config/tinyproxy | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"tinyproxy"}' | jsonfilter -e '@.tinyproxy.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_TINYPROXY_PACKAGE
