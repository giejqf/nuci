#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-nextdns removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_NEXTDNS_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-nextdns-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_NEXTDNS_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-nextdns-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add nextdns >/dev/null

cp -p /etc/config/nextdns "$home/config"
if /etc/init.d/nextdns enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/nextdns running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/nextdns stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/nextdns
	if ! apk info -e nuci-app-nextdns >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-nextdns-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/nextdns enable; else /etc/init.d/nextdns disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/nextdns start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/nextdns stop >/dev/null 2>&1 || true
uci set nextdns.main.enabled='1'
uci set nextdns.main.setup_router='0'
uci set nextdns.main.listen='127.0.0.1:5343'
uci set nextdns.main.nuci_unknown='preserved'
uci commit nextdns

sha256sum /etc/config/nextdns /etc/init.d/nextdns /usr/sbin/nextdns /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"nextdns"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		for (let k, v in d?.nextdns?.instances ?? {})
			if (v.running && v.pid) { print(v.pid); exit(0); }
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/nextdns stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/nextdns start >/dev/null
		n=0
		while [ -z "$pid" ]; do
			pid="$(get_pid)"
			[ -n "$pid" ] && break
			n=$((n + 1))
			[ "$n" -le 15 ] || exit 1
			sleep 1
		done
	fi
	for cycle in 1 2; do
		apk del nuci-app-nextdns >/dev/null
		[ ! -e /usr/share/nuci/apps/nextdns.json ]
		[ ! -e /etc/init.d/nuci-nextdns ]
		if ubus call service list '{"name":"nuci-nextdns"}' | grep -q nuci-nextdns; then echo 'App reload marker was not removed' >&2; exit 1; fi
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-nextdns-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/nextdns.json ]
		/etc/init.d/nuci-nextdns enabled
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_NEXTDNS_PACKAGE
