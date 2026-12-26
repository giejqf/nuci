#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-tor removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_TOR_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-tor-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_TOR_PACKAGE'
set -eu
# The daemon has its own user: start it with the umask it gets at boot.
umask 022
home=/tmp/nuci-tor-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cp -p /etc/config/tor "$home/tor"
cp -p /etc/config/tor-hs "$home/tor-hs"
if /etc/init.d/tor enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/tor running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/tor stop >/dev/null 2>&1 || true
	cp -p "$home/tor" /etc/config/tor
	cp -p "$home/tor-hs" /etc/config/tor-hs
	if ! apk info -e nuci-app-tor >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-tor-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/tor enable; else /etc/init.d/tor disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/tor start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/tor stop >/dev/null 2>&1 || true
uci set tor.conf.nuci_unknown='preserved'
uci commit tor

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/tor start >/dev/null
		sleep 2
	else
		/etc/init.d/tor stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/tor /etc/config/tor-hs | sha256sum | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"tor"}' | jsonfilter -e '@.tor.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: tor failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-tor >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/tor.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-tor.uc ]
		apk add --allow-untrusted /tmp/nuci-app-tor-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/tor.json ]
		[ -f /usr/share/rpcd/ucode/nuci-tor.uc ]
		[ "$(sha256sum /etc/config/tor /etc/config/tor-hs | sha256sum | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"tor"}' | jsonfilter -e '@.tor.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_TOR_PACKAGE
