#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Write a signed apk v3 index (packages.adb) for the .apk files in DIR, using
# the SDK's host apk-tools. Runs in the amd64 container on other hosts.
# Usage: tools/sdk/mkndx.sh DIR KEY.pem
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
VERSION="${NUCI_SDK_VERSION:-${OPENWRT_VERSION:-$(cat "$REPO/tools/openwrt-version")}}"
TARGET="${NUCI_SDK_TARGET:-x86/64}"
DIR="$(cd "$1" && pwd)"
KEY="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"

if [ "$(uname -m)" != "x86_64" ] && [ "${NUCI_SDK_DOCKER:-1}" = 1 ] && [ -z "${NUCI_SDK_IN_DOCKER:-}" ]; then
	docker build -q --platform linux/amd64 -t nuci-sdk-builder "$REPO/tools/sdk" >/dev/null
	exec docker run --rm --platform linux/amd64 --user "$(id -u):$(id -g)" -e HOME=/tmp -e NUCI_SDK_IN_DOCKER=1 \
		-e NUCI_SDK_VERSION="$VERSION" -e NUCI_SDK_TARGET="$TARGET" \
		-v "$REPO:$REPO" -v "$DIR:$DIR" -v "$(dirname "$KEY"):$(dirname "$KEY")" -w "$REPO" \
		nuci-sdk-builder "$REPO/tools/sdk/mkndx.sh" "$DIR" "$KEY"
fi

set -- "$REPO/tools/sdk/work/openwrt-sdk-$VERSION-${TARGET//\//-}_"*
SDK="$1"
[ -x "$SDK/staging_dir/host/bin/apk" ] || { echo "run tools/sdk/build.sh first (it unpacks the SDK)" >&2; exit 1; }
APK="$SDK/staging_dir/host/bin/apk"

cd "$DIR"
"$APK" mkndx --allow-untrusted --sign "$KEY" --output packages.adb ./*.apk
"$APK" adbdump --format json packages.adb > /dev/null
echo "signed index: $DIR/packages.adb"
