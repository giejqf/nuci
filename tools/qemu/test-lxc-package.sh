#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify app package cycles preserve native containers and their state.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_LXC_SSH_PORT:-2223}"
nuci_lxc_apk="$REPO_ROOT/dist/feed/nuci-app-lxc-0.6.0-r1.apk"
lab_put /tmp "$nuci_lxc_apk"
lab_ssh 'sh -s' <<'ROUTER'
set -eu
# Keep the backend installed explicitly so APK only removes the NuCI package.
apk add lxc-config lxc-ls lxc-info lxc-start lxc-stop lxc-freeze lxc-unfreeze lxc-destroy lxc-create
name=nuci-lxc-package-$$
path=/srv/lxc/$name
test ! -e "$path"
lxc-create -n "$name" -t none </dev/null
cleanup() {
	if ! apk info -e nuci-app-lxc >/dev/null; then
		apk add --allow-untrusted /tmp/nuci-app-lxc-0.6.0-r1.apk >/dev/null
	fi
	lxc-stop -n "$name" -k >/dev/null 2>&1 || true
	lxc-destroy -n "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
mkdir -p "$path/rootfs/bin" "$path/rootfs/lib" "$path/rootfs/sbin"
cp /bin/busybox "$path/rootfs/bin/"
cp -L /lib/ld-musl-*.so.1 /lib/libgcc_s.so.1 "$path/rootfs/lib/"
cat > "$path/rootfs/sbin/init" <<'INIT'
#!/bin/busybox sh
trap 'exit 0' PWR TERM INT
while true; do /bin/busybox sleep 1; done
INIT
chmod 755 "$path/rootfs/sbin/init"
printf '%s\n' "lxc.uts.name = $name" "lxc.net.0.type = empty" "lxc.rootfs.path = dir:$path/rootfs" > "$path/config"
printf '%s\n' 'NuCI verifies package removal leaves container data alone.' > "$path/rootfs/marker"
fingerprint() {
	sha256sum "$path/config" "$path/rootfs/marker" /etc/config/lxc /etc/lxc/lxc.conf /usr/bin/lxc-start
}
before=$(fingerprint)
for state in STOPPED RUNNING; do
	pid=
	if [ "$state" = RUNNING ]; then
		lxc-start -n "$name" -d
		[ "$(lxc-info -n "$name" -sH)" = RUNNING ]
		pid=$(lxc-info -n "$name" -pH)
	fi
	apk del nuci-app-lxc
	[ ! -e /usr/share/nuci/apps/lxc.json ]
	[ "$(lxc-info -n "$name" -sH)" = "$state" ]
	[ "$(fingerprint)" = "$before" ]
	apk add --allow-untrusted /tmp/nuci-app-lxc-0.6.0-r1.apk
	[ "$(lxc-info -n "$name" -sH)" = "$state" ]
	[ "$(fingerprint)" = "$before" ]
	if [ -n "$pid" ]; then [ "$(lxc-info -n "$name" -pH)" = "$pid" ]; fi
	echo "PASS $state: native state, PID, configuration and container data preserved"
done
ROUTER
