#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify nuci-app-sfp-info removal/reinstallation preserves core configs and restores RPC/manifest.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_SFP_SSH_PORT:-2223}"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
lab_put /tmp "$nuci_repo/dist/feed/nuci-app-sfp-info-0.6.0-r1.apk"

lab_ssh 'sh -s' <<'NUCI_SFP_PACKAGE'
set -eu
core_hash="$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')"

for cycle in 1 2; do
	apk del nuci-app-sfp-info >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ ! -e /usr/share/nuci/apps/sfp-info.json ]
	[ ! -e /usr/share/rpcd/ucode/nuci-sfp-info.uc ]
	apk add --allow-untrusted /tmp/nuci-app-sfp-info-0.6.0-r1.apk >/dev/null
	/etc/init.d/rpcd reload
	sleep 1
	[ -f /usr/share/nuci/apps/sfp-info.json ]
	[ -f /usr/share/rpcd/ucode/nuci-sfp-info.uc ]
	[ "$(sha256sum /etc/config/system /etc/config/network /etc/config/firewall /etc/config/uhttpd | sha256sum | awk '{print $1}')" = "$core_hash" ]
done
echo "PASS: nuci-app-sfp-info manifest/plugin restored and core hashes preserved across 2 cycles"
NUCI_SFP_PACKAGE
