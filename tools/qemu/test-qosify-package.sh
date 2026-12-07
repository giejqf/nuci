#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-qosify removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_QOSIFY_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-qosify-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_QOSIFY_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-qosify-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add qosify >/dev/null

cp -p /etc/config/qosify "$home/config"
if /etc/init.d/qosify enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/qosify running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/qosify stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/qosify
	if ! apk info -e nuci-app-qosify >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-qosify-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/qosify enable; else /etc/init.d/qosify disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/qosify start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/qosify stop >/dev/null 2>&1 || true
uci set qosify.@defaults[0].nuci_unknown='preserved'
uci commit qosify

sha256sum /etc/config/qosify /etc/qosify/00-defaults.conf /etc/init.d/qosify /usr/sbin/qosify /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"qosify"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		for (let k, v in d?.qosify?.instances ?? {})
			if (v.running && v.pid) { print(v.pid); exit(0); }
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/qosify stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/qosify start >/dev/null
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
		apk del nuci-app-qosify >/dev/null
		[ ! -e /usr/share/nuci/apps/qosify.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-qosify-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/qosify.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_QOSIFY_PACKAGE
