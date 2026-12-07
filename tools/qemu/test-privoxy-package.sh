#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-privoxy removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_PRIVOXY_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-privoxy-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_PRIVOXY_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-privoxy-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

apk add privoxy >/dev/null

cp -p /etc/config/privoxy "$home/config"
if /etc/init.d/privoxy enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if [ -f /var/run/privoxy.pid ] && kill -0 "$(cat /var/run/privoxy.pid)" 2>/dev/null; then
	echo 1 > "$home/active"
else
	echo 0 > "$home/active"
fi

cleanup() {
	/etc/init.d/privoxy stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/privoxy
	if ! apk info -e nuci-app-privoxy >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-privoxy-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/privoxy enable; else /etc/init.d/privoxy disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/privoxy start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/privoxy stop >/dev/null 2>&1 || true
uci set privoxy.system='system'
uci set privoxy.system.nuci_unknown='preserved'
uci commit privoxy

sha256sum /etc/config/privoxy /etc/init.d/privoxy /usr/sbin/privoxy /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

get_pid() {
	if [ -f /var/run/privoxy.pid ]; then
		p="$(cat /var/run/privoxy.pid)"
		if [ -n "$p" ] && kill -0 "$p" 2>/dev/null; then
			printf '%s' "$p"
		fi
	fi
}

for state in STOPPED RUNNING; do
	/etc/init.d/privoxy stop >/dev/null 2>&1 || true
	pid=
	if [ "$state" = RUNNING ]; then
		/etc/init.d/privoxy start >/dev/null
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
		apk del nuci-app-privoxy >/dev/null
		[ ! -e /usr/share/nuci/apps/privoxy.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null

		apk add --allow-untrusted /tmp/nuci-app-privoxy-0.6.0-r1.apk >/dev/null
		[ -f /usr/share/nuci/apps/privoxy.json ]
		[ "$(get_pid)" = "$pid" ]
		sha256sum -c "$home/before.sha" >/dev/null
	done
	echo "PASS $state: native state, PID ($pid), config and hashes preserved across 2 cycles"
done
NUCI_PRIVOXY_PACKAGE
