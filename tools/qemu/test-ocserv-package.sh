#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-ocserv removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_OCSERV_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-ocserv-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_OCSERV_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-ocserv-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add ocserv >/dev/null

cp -p /etc/config/ocserv "$home/config"
if /etc/init.d/ocserv enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/ocserv running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/ocserv stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/ocserv
	if ! apk info -e nuci-app-ocserv >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-ocserv-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/ocserv enable; else /etc/init.d/ocserv disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/ocserv start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/ocserv stop >/dev/null 2>&1 || true
uci set ocserv.config.port='4445'
uci set ocserv.config.nuci_unknown='preserved'
uci commit ocserv

sha256sum /etc/config/ocserv /etc/init.d/ocserv /usr/sbin/ocserv /etc/ocserv/ocserv.conf.template /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"ocserv"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		for (let k, v in d?.ocserv?.instances ?? {})
			if (v.running && v.pid) { print(v.pid); exit(0); }
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/ocserv stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/ocserv start >/dev/null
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
		apk del nuci-app-ocserv >/dev/null
		[ ! -e /usr/share/nuci/apps/ocserv.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-ocserv-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/ocserv.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_OCSERV_PACKAGE
