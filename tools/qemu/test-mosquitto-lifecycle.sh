#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify all 4 boot/running adoption and removal cycles for nuci-app-mosquitto.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_MOSQUITTO_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-mosquitto-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_MOSQUITTO_LIFECYCLE'
set -eu
umask 077
home=/tmp/nuci-mosquitto-lifecycle
[ ! -e "$home" ]
mkdir -m 700 "$home"

# Keep native backend installed explicitly so APK only removes nuci-app-mosquitto.
apk add mosquitto-ssl mosquitto-client-ssl >/dev/null

cp -p /etc/config/mosquitto "$home/config"
if [ -f /etc/nuci-mosquitto/native-boot ]; then
	cp -p /etc/nuci-mosquitto/native-boot "$home/native-boot"
else
	if /etc/init.d/mosquitto enabled; then echo 1 > "$home/native-boot"; else echo 0 > "$home/native-boot"; fi
fi
if [ -x /etc/init.d/nuci-mosquitto ] && /etc/init.d/nuci-mosquitto enabled; then echo 1 > "$home/own-boot"; else echo 0 > "$home/own-boot"; fi
if [ -x /etc/init.d/nuci-mosquitto ] && /etc/init.d/nuci-mosquitto running; then echo 1 > "$home/own-active"; else echo 0 > "$home/own-active"; fi

cleanup() {
	if [ -f "$home/foreign.pid" ]; then
		start-stop-daemon -K -p "$home/foreign.pid" -x /usr/sbin/mosquitto >/dev/null 2>&1 || true
	fi
	if [ -x /etc/init.d/nuci-mosquitto ]; then /etc/init.d/nuci-mosquitto stop >/dev/null 2>&1 || true; fi
	/etc/init.d/mosquitto stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/mosquitto
	if ! apk info -e nuci-app-mosquitto >/dev/null 2>&1; then
		if [ "$(cat "$home/native-boot")" = 1 ]; then /etc/init.d/mosquitto enable; else /etc/init.d/mosquitto disable; fi
		apk add --allow-untrusted /tmp/nuci-app-mosquitto-0.6.0-r1.apk >/dev/null
	fi
	cp -p "$home/native-boot" /etc/nuci-mosquitto/native-boot
	if [ "$(cat "$home/own-boot")" = 1 ]; then /etc/init.d/nuci-mosquitto enable; else /etc/init.d/nuci-mosquitto disable; fi
	if [ "$(cat "$home/own-active")" = 1 ]; then /etc/init.d/nuci-mosquitto start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

pubsub_ok() {
	n=0
	while ! netstat -tln 2>/dev/null | grep -q ':1883 '; do
		n=$((n + 1))
		[ "$n" -le 15 ] || return 1
		sleep 1
	done
	mosquitto_sub -h 127.0.0.1 -p 1883 -t 'nuci/lifecycle' -C 1 -W 8 > "$home/msg" &
	spid=$!
	sleep 1
	mosquitto_pub -h 127.0.0.1 -p 1883 -t 'nuci/lifecycle' -m 'alive'
	wait "$spid"
	[ "$(cat "$home/msg")" = "alive" ]
}

private_files() {
	ucode -e 'import { lstat } from "fs"; for (let p in ["/etc/config/mosquitto", "/tmp/mosquitto.generated.conf"]) { let s = lstat(p); if (!s || s.type != "file" || (s.mode & 511) != 384) exit(1); }'
}

if apk info -e nuci-app-mosquitto >/dev/null 2>&1; then
	/etc/init.d/nuci-mosquitto stop >/dev/null 2>&1 || true
	apk del nuci-app-mosquitto >/dev/null
fi
/etc/init.d/mosquitto stop >/dev/null 2>&1 || true

uci set mosquitto.owrt.use_uci='1'
uci set mosquitto.mosquitto.no_remote_access='1'
uci set mosquitto.mosquitto.allow_anonymous='1'
uci set mosquitto.mosquitto.nuci_unknown='preserved'
uci commit mosquitto

sha256sum /etc/config/mosquitto /etc/init.d/mosquitto /usr/sbin/mosquitto /etc/mosquitto/mosquitto.conf /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

for boot in 0 1; do
	for active in 0 1; do
		/etc/init.d/mosquitto stop >/dev/null 2>&1 || true
		if [ "$boot" = 1 ]; then /etc/init.d/mosquitto enable; else /etc/init.d/mosquitto disable; fi
		if [ "$active" = 1 ]; then /etc/init.d/mosquitto start >/dev/null; pubsub_ok; fi
		for cycle in 1 2; do
			apk add --allow-untrusted /tmp/nuci-app-mosquitto-0.6.0-r1.apk >/dev/null
			! /etc/init.d/mosquitto enabled
			[ "$(cat /etc/nuci-mosquitto/native-boot)" = "$boot" ]
			if [ "$boot" = 1 ]; then /etc/init.d/nuci-mosquitto enabled; else ! /etc/init.d/nuci-mosquitto enabled; fi
			if [ "$active" = 1 ]; then
				/etc/init.d/nuci-mosquitto running
				pubsub_ok
				private_files
			else
				! /etc/init.d/nuci-mosquitto running
			fi
			sha256sum -c "$home/before.sha" >/dev/null

			apk del nuci-app-mosquitto >/dev/null
			[ ! -e /etc/init.d/nuci-mosquitto ]
			[ ! -e /etc/nuci-mosquitto/native-boot ]
			if [ "$boot" = 1 ]; then /etc/init.d/mosquitto enabled; else ! /etc/init.d/mosquitto enabled; fi
			if [ "$active" = 1 ]; then
				/etc/init.d/mosquitto running
				pubsub_ok
				private_files
			else
				! /etc/init.d/mosquitto running
			fi
			sha256sum -c "$home/before.sha" >/dev/null
		done
		echo "PASS boot=$boot active=$active: private native adapter, pub/sub, boot restoration and hashes"
	done
done

# Foreign manually started mosquitto must be refused and kept alive.
/etc/init.d/mosquitto stop >/dev/null 2>&1 || true
apk add --allow-untrusted /tmp/nuci-app-mosquitto-0.6.0-r1.apk >/dev/null
# Installing or upgrading the mosquitto package starts the stock service again: Start takes over.
/etc/init.d/mosquitto enable
/etc/init.d/mosquitto start
/usr/libexec/nuci/mosquitto-controller service start
if /etc/init.d/mosquitto enabled || /etc/init.d/mosquitto running; then
	echo 'The stock service is still there after Start' >&2
	exit 1
fi
/etc/init.d/nuci-mosquitto running
/etc/init.d/nuci-mosquitto stop >/dev/null
echo 'PASS restarted stock service: Start replaces it'
printf 'listener 1889 127.0.0.1\nallow_anonymous true\n' > "$home/foreign.conf"
start-stop-daemon -S -b -m -p "$home/foreign.pid" -x /usr/sbin/mosquitto -- -c "$home/foreign.conf"
sleep 1
kill -0 "$(cat "$home/foreign.pid")"
if /usr/libexec/nuci/mosquitto-controller service start >/dev/null 2>&1; then
	echo 'Foreign mosquitto was incorrectly accepted by start' >&2
	exit 1
fi
if /usr/libexec/nuci/mosquitto-controller adopt >/dev/null 2>&1; then
	echo 'Foreign mosquitto was incorrectly adopted' >&2
	exit 1
fi
kill -0 "$(cat "$home/foreign.pid")"
echo 'PASS foreign manual broker: start/adopt refuse it and preserve its PID'
NUCI_MOSQUITTO_LIFECYCLE
