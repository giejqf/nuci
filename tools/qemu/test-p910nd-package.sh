#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-p910nd removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_P910ND_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-p910nd-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_P910ND_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-p910nd-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add p910nd >/dev/null

cp -p /etc/config/p910nd "$home/config"
if /etc/init.d/p910nd enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/p910nd running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/p910nd stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/p910nd
	if ! apk info -e nuci-app-p910nd >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-p910nd-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/p910nd enable; else /etc/init.d/p910nd disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/p910nd start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/p910nd stop >/dev/null 2>&1 || true
uci set p910nd.@p910nd[0].enabled='1'
uci set p910nd.@p910nd[0].device='/dev/null'
uci set p910nd.@p910nd[0].port='2'
uci set p910nd.@p910nd[0].bind='127.0.0.1'
uci set p910nd.@p910nd[0].nuci_unknown='preserved'
uci commit p910nd

sha256sum /etc/config/p910nd /etc/init.d/p910nd /usr/sbin/p910nd /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"p910nd"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		for (let k, v in d?.p910nd?.instances ?? {})
			if (v.running && v.pid) { print(v.pid); exit(0); }
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/p910nd stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/p910nd start >/dev/null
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
		apk del nuci-app-p910nd >/dev/null
		[ ! -e /usr/share/nuci/apps/p910nd.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-p910nd-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/p910nd.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_P910ND_PACKAGE
