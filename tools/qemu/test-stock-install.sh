#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Run against a freshly booted stock lab, before provision.sh. Installing
# extra apps or manually restarting rpcd would mask missing post-install hooks.
set -euo pipefail
. "$(dirname "$0")/common.sh"
feed="${NUCI_PKG_DIR:-$REPO_ROOT/dist/feed}"

for i in $(seq 1 120); do
	lab_ssh true 2>/dev/null && break
	[ "$i" -lt 120 ] || die "stock lab did not boot"
	sleep 2
done
lab_ssh 'test ! -e /www/nuci/index.html' || die "expected a fresh stock lab"
lab_put /tmp/nuci-stock "$feed"/{rpcd-mod-nuci,nuci-base,nuci}-[0-9]*.apk
# ssh answers before the WAN and DNS are up, so the first lists can fail.
for i in $(seq 1 12); do
	lab_ssh 'apk update' && break
	[ "$i" -lt 12 ] || die "package lists are not available"
	sleep 5
done
lab_ssh 'apk add --allow-untrusted /tmp/nuci-stock/*.apk'

base="http://127.0.0.1:$NUCI_HTTP_PORT"
# uhttpd can be restarting after the package transaction.
for i in $(seq 1 15); do
	curl -fsS -m 5 "$base/nuci/" | grep -q '<title>NuCI</title>' && break
	[ "$i" -lt 15 ] || die "NuCI did not start"
	sleep 2
done
curl -fsS "$base/nuci/probe" | jq -e '.ok == true'
curl -fsS -d '{"jsonrpc":"2.0","id":1,"method":"call","params":["00000000000000000000000000000000","system","board",{}]}' \
	"$base/ubus" | jq -e --arg version "$DEFAULT_VERSION" '.result[0] == 0 and .result[1].release.version == $version'
