#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-tailscale-community removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_TAILSCALE_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-tailscale-community-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_TAILSCALE_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-tailscale-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cp -p /etc/config/tailscale "$home/config"
if /etc/init.d/tailscale enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/tailscale running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/tailscale stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/tailscale
	if ! apk info -e nuci-app-tailscale-community >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-tailscale-community-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/tailscale enable; else /etc/init.d/tailscale disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/tailscale start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/tailscale stop >/dev/null 2>&1 || true
uci set tailscale.settings.nuci_unknown='preserved'
uci commit tailscale

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/tailscale start >/dev/null
		sleep 2
	else
		/etc/init.d/tailscale stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/tailscale | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"tailscale"}' | jsonfilter -e '@.tailscale.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: tailscale failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-tailscale-community >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/tailscale-community.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-tailscale-community.uc ]
		apk add --allow-untrusted /tmp/nuci-app-tailscale-community-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/tailscale-community.json ]
		[ -f /usr/share/rpcd/ucode/nuci-tailscale-community.uc ]
		[ "$(sha256sum /etc/config/tailscale | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"tailscale"}' | jsonfilter -e '@.tailscale.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_TAILSCALE_PACKAGE
