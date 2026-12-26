#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-sshtunnel removal/reinstallation preserves native service, PID, config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_SSHTUNNEL_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-sshtunnel-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_SSHTUNNEL_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-sshtunnel-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

# The key below is made with ssh-keygen, which neither package depends on.
apk add sshtunnel openssh-client openssh-keygen >/dev/null

cp -p /etc/config/sshtunnel "$home/config"
cp -p /etc/dropbear/authorized_keys "$home/auth" 2>/dev/null || : > "$home/auth"
if /etc/init.d/sshtunnel enabled; then echo 1 > "$home/boot"; else echo 0 > "$home/boot"; fi
if /etc/init.d/sshtunnel running; then echo 1 > "$home/active"; else echo 0 > "$home/active"; fi

cleanup() {
	/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
	cp -p "$home/config" /etc/config/sshtunnel
	cp -p "$home/auth" /etc/dropbear/authorized_keys
	rm -f /root/.ssh/id_nuci_pkg /root/.ssh/id_nuci_pkg.pub
	if ! apk info -e nuci-app-sshtunnel >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-sshtunnel-0.6.0-r1.apk >/dev/null
	fi
	if [ "$(cat "$home/boot")" = 1 ]; then /etc/init.d/sshtunnel enable; else /etc/init.d/sshtunnel disable; fi
	if [ "$(cat "$home/active")" = 1 ]; then /etc/init.d/sshtunnel start >/dev/null; fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
mkdir -p -m 700 /root/.ssh
rm -f /root/.ssh/id_nuci_pkg /root/.ssh/id_nuci_pkg.pub
ssh-keygen -t ed25519 -q -N '' -f /root/.ssh/id_nuci_pkg
cat /root/.ssh/id_nuci_pkg.pub >> /etc/dropbear/authorized_keys

uci set sshtunnel.pkgloop=server
uci set sshtunnel.pkgloop.hostname='127.0.0.1'
uci set sshtunnel.pkgloop.port='22'
uci set sshtunnel.pkgloop.user='root'
uci set sshtunnel.pkgloop.IdentityFile='/root/.ssh/id_nuci_pkg'
uci set sshtunnel.pkgloop.StrictHostKeyChecking='no'
uci set sshtunnel.pkgloop.nuci_unknown='preserved'
uci set sshtunnel.pkgtun=tunnelL
uci set sshtunnel.pkgtun.enabled='1'
uci set sshtunnel.pkgtun.server='pkgloop'
uci set sshtunnel.pkgtun.localaddress='127.0.0.1'
uci set sshtunnel.pkgtun.localport='18089'
uci set sshtunnel.pkgtun.remoteaddress='127.0.0.1'
uci set sshtunnel.pkgtun.remoteport='80'
uci commit sshtunnel

run_cycle() {
	mode="$1"
	if [ "$mode" = "RUNNING" ]; then
		/etc/init.d/sshtunnel start >/dev/null
		sleep 2
	else
		/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
	fi
	cfg_hash="$(sha256sum /etc/config/sshtunnel | awk '{print $1}')"
	core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"
	pid_before="$(ubus call service list '{"name":"sshtunnel"}' | jsonfilter -e '@.sshtunnel.instances.*.pid' 2>/dev/null | head -n 1 || true)"
	if [ "$mode" = "RUNNING" ] && [ -z "$pid_before" ]; then
		echo "ERROR: sshtunnel failed to start" >&2
		exit 1
	fi
	for cycle in 1 2; do
		apk del nuci-app-sshtunnel >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ ! -e /usr/share/nuci/apps/sshtunnel.json ]
		[ ! -e /usr/share/rpcd/ucode/nuci-sshtunnel.uc ]
		apk add --allow-untrusted /tmp/nuci-app-sshtunnel-0.6.0-r1.apk >/dev/null
		/etc/init.d/rpcd reload
		sleep 1
		[ -f /usr/share/nuci/apps/sshtunnel.json ]
		[ -f /usr/share/rpcd/ucode/nuci-sshtunnel.uc ]
		[ "$(sha256sum /etc/config/sshtunnel | awk '{print $1}')" = "$cfg_hash" ]
		[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
		pid_after="$(ubus call service list '{"name":"sshtunnel"}' | jsonfilter -e '@.sshtunnel.instances.*.pid' 2>/dev/null | head -n 1 || true)"
		[ "$pid_after" = "$pid_before" ]
	done
	echo "PASS $mode: native state, PID ($pid_before), config and hashes preserved across 2 cycles"
}

run_cycle STOPPED
run_cycle RUNNING
NUCI_SSHTUNNEL_PACKAGE
