#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-olsr-services removal/reinstallation preserves native olsrd config and hashes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_OLSR_SERVICES_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-olsr-services-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_OLSR_SVC_PACKAGE'
set -eu
umask 077
home=/tmp/nuci-olsr-svc-package
[ ! -e "$home" ]
mkdir -m 700 "$home"

cleanup() {
	if ! apk info -e nuci-app-olsr-services >/dev/null 2>&1; then
		apk add --allow-untrusted /tmp/nuci-app-olsr-services-0.6.0-r1.apk >/dev/null
	fi
	rm -rf "$home"
}
trap cleanup EXIT INT TERM

sha256sum /etc/config/olsrd /etc/config/olsrd6 /etc/config/network /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$home/before.sha"

for cycle in 1 2; do
	apk del nuci-app-olsr-services >/dev/null
	[ ! -e /usr/share/nuci/apps/olsr-services.json ]
	sha256sum -c "$home/before.sha" >/dev/null

	apk add --allow-untrusted /tmp/nuci-app-olsr-services-0.6.0-r1.apk >/dev/null
	[ -f /usr/share/nuci/apps/olsr-services.json ]
	sha256sum -c "$home/before.sha" >/dev/null
done
echo "PASS: native config and hashes preserved across 2 cycles"
NUCI_OLSR_SVC_PACKAGE
