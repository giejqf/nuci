#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-natmap removal/reinstallation preserves native service, PID, config and boot state.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_NATMAP_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-natmap-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_NATMAP_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-natmap-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

# Keep native backend installed explicitly so APK only removes the NuCI UI package.
apk add natmap >/dev/null

cp -p /etc/config/natmap "$home/config"
if /etc/init.d/natmap enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/natmap running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/natmap stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/natmap
	if ! apk info -e nuci-app-natmap >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-natmap-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/natmap enable; else /etc/init.d/natmap disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/natmap start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/natmap stop >/dev/null 2>&1 || true
uci set natmap.@natmap[0].enable='1'
uci set natmap.@natmap[0].family='ipv4'
uci set natmap.@natmap[0].udp_mode='1'
uci set natmap.@natmap[0].stun_server='127.0.0.1:13479'
uci set natmap.@natmap[0].port='18091'
uci set natmap.@natmap[0].nuci_unknown='preserved'
uci commit natmap

sha256sum /etc/config/natmap /etc/init.d/natmap /usr/bin/natmap /usr/lib/natmap/update.sh /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"natmap"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		for (let k, v in d?.natmap?.instances ?? {})
			if (v.running && v.pid) { print(v.pid); exit(0); }
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/natmap stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/natmap start >/dev/null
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
		apk del nuci-app-natmap >/dev/null
		[ ! -e /usr/share/nuci/apps/natmap.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-natmap-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/natmap.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_NATMAP_PACKAGE
