#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-softether removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_SOFTETHER_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-softether-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_SOFTETHER_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-softether-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add softethervpn5-client >/dev/null

cp -p /usr/libexec/softethervpn/vpn_client.config "$home/config"
if /etc/init.d/softethervpnclient enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/softethervpnclient running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/softethervpnclient stop >/dev/null 2>&1 || true
	cp -p "$home/config" /usr/libexec/softethervpn/vpn_client.config
	if ! apk info -e nuci-app-softether >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-softether-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/softethervpnclient enable; else /etc/init.d/softethervpnclient disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/softethervpnclient start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/softethervpnclient start >/dev/null
		sleep 2
	else
		/etc/init.d/softethervpnclient stop >/dev/null 2>&1 || true
		# The client writes its configuration while it exits.
		n=0
		while pgrep vpnclient >/dev/null; do
			n=$((n + 1))
			[ "$n" -le 20 ] || { echo "ERROR: the client does not stop" >&2; exit 1; }
			sleep 1
		done
	fi
	cfg_hash="$(sha256sum /usr/libexec/softethervpn/vpn_client.config | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"softethervpnclient"}' | jsonfilter -e '@.softethervpnclient.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: softethervpnclient failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-softether >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/softether.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-softether.uc ]
		apk add --allow-untrusted /tmp/nuci-app-softether-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/softether.json ]
		[ -f /usr/share/rpcd/ucode/nuci-softether.uc ]
		[ "$(sha256sum /usr/libexec/softethervpn/vpn_client.config | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"softethervpnclient"}' | jsonfilter -e '@.softethervpnclient.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_SOFTETHER_PACKAGE
