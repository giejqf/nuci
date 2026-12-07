#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-nut removal/reinstallation preserves native NUT services, PIDs, configs and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_NUT_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-nut-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_NUT_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-nut-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add nut nut-upsmon nut-server nut-upsc nut-web-cgi nut-upscmd nut-driver-dummy-ups >/dev/null

for c in nut_server nut_monitor nut_cgi; do cp -p "/etc/config/$c" "$home/$c"; done
devFile=/etc/nut/nuci-pkg.dev

cleanup() {
	/etc/init.d/nut-monitor stop >/dev/null 2>&1 || true
	/etc/init.d/nut-server stop >/dev/null 2>&1 || true
	for c in nut_server nut_monitor nut_cgi; do cp -p "$home/$c" "/etc/config/$c"; done
	if ! apk info -e nuci-app-nut >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-nut-0.6.0-r1.apk >/dev/null
	fi
	rm -rf "$home" "$devFile"
}
trap cleanup EXIT INT TERM

/etc/init.d/nut-monitor stop >/dev/null 2>&1 || true
/etc/init.d/nut-server stop >/dev/null 2>&1 || true
mkdir -p /etc/nut
printf 'ups.status: OL\nbattery.charge: 95\n' > "$devFile"
chmod 644 "$devFile"
uci set nut_server.pkgups=driver
uci set nut_server.pkgups.driver='dummy-ups'
uci set nut_server.pkgups.port='nuci-pkg.dev'
uci add nut_server listen_address >/dev/null
uci set nut_server.@listen_address[-1].address='127.0.0.1'
uci set nut_server.@listen_address[-1].port='3493'
uci commit nut_server

sha256sum /etc/config/nut_server /etc/config/nut_monitor /etc/config/nut_cgi /etc/init.d/nut-server /etc/init.d/nut-monitor /etc/init.d/nut-cgi /usr/sbin/upsd /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	ubus call service list '{"name":"nut-server"}' | ucode -e '
		import { stdin } from "fs";
		let d = json(stdin.read("all"));
		let p = d?.["nut-server"]?.instances?.upsd?.pid;
		if (d?.["nut-server"]?.instances?.upsd?.running && p) print(p);
	'
}

for state in STOPPED RUNNING; do
	/etc/init.d/nut-server stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/nut-server start >/dev/null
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
		apk del nuci-app-nut >/dev/null
		[ ! -e /usr/share/nuci/apps/nut.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-nut-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/nut.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, upsd PID ($pid), configs and hashes preserved across 2 cycles"
done
NUCI_NUT_PACKAGE
