#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-rp-pppoe-server removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_PPPOE_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-rp-pppoe-server-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_PPPOE_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-pppoe-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add rp-pppoe-server >/dev/null

cp -p /etc/config/pppoe "$home/config"
if /etc/init.d/pppoe-server enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/pppoe-server running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/pppoe-server stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/pppoe
	if ! apk info -e nuci-app-rp-pppoe-server >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-rp-pppoe-server-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/pppoe-server enable; else /etc/init.d/pppoe-server disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/pppoe-server start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/pppoe-server stop >/dev/null 2>&1 || true
uci -q delete pppoe.nuci_pkg_srv || true
uci set pppoe.nuci_pkg_srv=pppoe_server
uci set pppoe.nuci_pkg_srv.enabled='1'
uci set pppoe.nuci_pkg_srv.interface='lan'
uci set pppoe.nuci_pkg_srv.localip='10.20.0.1'
uci set pppoe.nuci_pkg_srv.firstremoteip='10.20.0.10'
uci set pppoe.nuci_pkg_srv.maxsessions='64'
uci set pppoe.nuci_pkg_srv.optionsfile='/etc/ppp/pppoe-server-options'
uci set pppoe.nuci_pkg_srv.nuci_unknown='preserved'
uci commit pppoe

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/pppoe-server start >/dev/null
		sleep 1
	else
		/etc/init.d/pppoe-server stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/pppoe | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"pppoe-server"}' | jsonfilter -e '@["pppoe-server"].instances.*.pid' 2>/dev/null || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: pppoe-server failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-rp-pppoe-server >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/rp-pppoe-server.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-rp-pppoe-server.uc ]
		apk add --allow-untrusted /tmp/nuci-app-rp-pppoe-server-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/rp-pppoe-server.json ]
		[ -f /usr/share/rpcd/ucode/nuci-rp-pppoe-server.uc ]
		[ "$(sha256sum /etc/config/pppoe | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"pppoe-server"}' | jsonfilter -e '@["pppoe-server"].instances.*.pid' 2>/dev/null || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_PPPOE_PACKAGE
