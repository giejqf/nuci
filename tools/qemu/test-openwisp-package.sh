#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-openwisp removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_OPENWISP_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-openwisp-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_OPENWISP_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-openwisp-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add openwisp-config >/dev/null

cp -p /etc/config/openwisp "$home/config"
if /etc/init.d/openwisp-config enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/openwisp-config running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/openwisp-config stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/openwisp
	if ! apk info -e nuci-app-openwisp >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-openwisp-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/openwisp-config enable; else /etc/init.d/openwisp-config disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/openwisp-config start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/openwisp-config stop >/dev/null 2>&1 || true
uci set openwisp.http.url='http://127.0.0.1:18999'
uci set openwisp.http.shared_secret='pkg-test-secret'
uci set openwisp.http.registration_interval='60'
uci set openwisp.http.nuci_unknown='preserved'
uci commit openwisp

sha256sum /etc/config/openwisp /etc/init.d/openwisp-config /usr/sbin/openwisp-config /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"openwisp-config"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		for (let k, v in d?.["openwisp-config"]?.instances ?? {})
			if (v.running && v.pid) { print(v.pid); exit(0); }
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/openwisp-config stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/openwisp-config start >/dev/null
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
		apk del nuci-app-openwisp >/dev/null
		[ ! -e /usr/share/nuci/apps/openwisp.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-openwisp-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/openwisp.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_OPENWISP_PACKAGE
