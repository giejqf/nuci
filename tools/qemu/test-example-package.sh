#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Verify protected demo configuration with real APK removal/reinstallation.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-example-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-example first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
lab_ssh 'sh -s' <<'NUCI_EXAMPLE_PACKAGE'
set -eu
umask 077
nuci_demo_dir="/tmp/nuci-example-package-$$"
mkdir -m 700 "$nuci_demo_dir"
cp /etc/config/nuci_example "$nuci_demo_dir/original"
cleanup_example() {
 if ! apk info -e nuci-app-example >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-example-0.6.0-r1.apk >/dev/null; fi
 cp "$nuci_demo_dir/original" /etc/config/nuci_example
 rm -rf "$nuci_demo_dir"
}
trap cleanup_example EXIT
grep -Fx /etc/config/nuci_example /lib/apk/packages/nuci-app-example.conffiles
uci set nuci_example.first.first_option=package-preservation-canary
uci commit nuci_example
sha256sum /etc/config/nuci_example > "$nuci_demo_dir/before"
apk del nuci-app-example >/dev/null
[ ! -f /usr/share/nuci/apps/example.json ]
[ ! -f /usr/share/rpcd/ucode/nuci-example.uc ]
sha256sum -c "$nuci_demo_dir/before"
apk add --allow-untrusted /tmp/nuci-app-example-0.6.0-r1.apk >/dev/null
sha256sum -c "$nuci_demo_dir/before"
[ "$(uci get nuci_example.first.first_option)" = package-preservation-canary ]
ubus call nuci.example sample >/dev/null
echo 'PASS: declared conffile and custom configuration survive APK removal/reinstallation; manifest/plugin removed and restored'
NUCI_EXAMPLE_PACKAGE
