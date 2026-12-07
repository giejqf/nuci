#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Build a lab image with NuCI preinstalled using the OpenWrt Image Builder
# (AGENTS.md §7 "CI image"), so e2e does not depend on network installs.
# Needs the .apk files from tools/sdk/build.sh in dist/feed/.
# Output: tools/qemu/images/nuci-<version>[-armv8].img
#
# Env: NUCI_IB_VERSION (default 25.12.0), NUCI_TARGET (x86/64 | armsr/armv8)
#      NUCI_IB_ROOTFS_MIB: optional root filesystem partition size in MiB
#      NUCI_IB_NAME: optional output filename suffix for a separate lab image
#      NUCI_IB_PACKAGES: optional complete package list for an isolated app lab
#      NUCI_IB_ASU=1: instead, the image the build service would return for
#      an attended sysupgrade of the lab (ADR-0007): NuCI's upstream
#      dependencies and the lab packages, no NuCI, no extra files; written as
#      the sysupgrade image tools/qemu/images/asu-<version>[-armv8].img.gz
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
VERSION="${NUCI_IB_VERSION:-25.12.0}"
TARGET="${NUCI_TARGET:-x86/64}"
CACHE="$REPO/tools/imagebuilder/cache"
WORK="$REPO/tools/imagebuilder/work"
IMAGES="$REPO/tools/qemu/images"
# NuCI, its first-party apps (their DEPENDS pull in the backends) and what
# the lab needs (frps: the server of the frpc spec); LuCI is left out on purpose.
LAB="kmod-mac80211-hwsim wpad-basic-mbedtls iw 6in4 6rd ds-lite kmod-veth frps -luci -luci-light -luci-ssl -wpad-basic -wpad-mini"
PACKAGES="nuci nuci-app-wireguard nuci-app-ddns nuci-app-upnp nuci-app-sqm nuci-app-asu nuci-app-nlbwmon nuci-app-adblock nuci-app-adblock-fast nuci-app-adguardhome nuci-app-advanced-reboot nuci-app-openlist nuci-app-antiblock nuci-app-apinger nuci-app-aria2 nuci-app-babeld nuci-app-bcp38 nuci-app-bmx7 nuci-app-chrony nuci-app-clamav nuci-app-cloudflared nuci-app-commands nuci-app-coovachilli nuci-app-crowdsec-firewall-bouncer nuci-app-dawn nuci-app-csshnpd nuci-app-dcwapd nuci-app-dockerman nuci-app-dump1090 nuci-app-email nuci-app-eoip nuci-app-example nuci-app-filebrowser nuci-app-https-dns-proxy nuci-app-wol nuci-app-frpc nuci-app-frps nuci-app-minidlna nuci-app-uhttpd $LAB"
FILES="$REPO/tools/qemu/files"
ASU="${NUCI_IB_ASU:-0}"
ROOTFS_MIB="${NUCI_IB_ROOTFS_MIB:-}"
IMAGE_NAME="${NUCI_IB_NAME:-}"
if [ "$ASU" = 1 ]; then
	# What owut requests for the lab: its packages minus NuCI's, plus their dependencies.
	PACKAGES="uhttpd uhttpd-mod-ubus uhttpd-mod-ucode rpcd rpcd-mod-ucode rpcd-mod-file rpcd-mod-iwinfo rpcd-mod-rpcsys ucode ucode-mod-fs ucode-mod-ubus ucode-mod-uci wireguard-tools ddns-scripts miniupnpd-nftables sqm-scripts owut nlbwmon adblock https-dns-proxy etherwake frpc minidlna px5g-mbedtls $LAB"
	FILES=""
fi

log() { printf '[ib] %s\n' "$*" >&2; }
die() { printf '[ib] error: %s\n' "$*" >&2; exit 1; }

[[ -z "$ROOTFS_MIB" || "$ROOTFS_MIB" =~ ^[1-9][0-9]{1,4}$ ]] || die "invalid rootfs size"
[[ -z "$IMAGE_NAME" || "$IMAGE_NAME" =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "invalid image name"
if [ -n "${NUCI_IB_PACKAGES:-}" ]; then
	read -r -a IMAGE_PACKAGES <<< "${NUCI_IB_PACKAGES//$'\n'/ }"
	[ "${#IMAGE_PACKAGES[@]}" -gt 0 ] || die "empty package selection"
	for p in "${IMAGE_PACKAGES[@]}"; do
		[[ "$p" =~ ^-?[a-z0-9][a-z0-9.+_-]*$ ]] || die "invalid package name: $p"
	done
	PACKAGES="${IMAGE_PACKAGES[*]}"
fi

ls "$REPO"/dist/feed/*.apk >/dev/null 2>&1 || die "no packages in dist/feed (run tools/sdk/build.sh)"

if [ "$(uname -m)" != "x86_64" ] && [ "${NUCI_SDK_DOCKER:-1}" = 1 ] && [ -z "${NUCI_SDK_IN_DOCKER:-}" ]; then
	log "non-x86_64 host: running the Image Builder in an amd64 container"
	docker build -q --platform linux/amd64 -t nuci-sdk-builder "$REPO/tools/sdk" >/dev/null
	exec docker run --rm --init --platform linux/amd64 --user "$(id -u):$(id -g)" -e HOME=/tmp -e NUCI_SDK_IN_DOCKER=1 \
		-e NUCI_IB_VERSION="$VERSION" -e NUCI_TARGET="$TARGET" -e NUCI_IB_ASU="$ASU" \
		-e NUCI_IB_ROOTFS_MIB="$ROOTFS_MIB" -e NUCI_IB_NAME="$IMAGE_NAME" \
		-e NUCI_IB_PACKAGES="${NUCI_IB_PACKAGES:-}" \
		-v "$REPO:$REPO" -w "$REPO" nuci-sdk-builder "$REPO/tools/imagebuilder/build.sh"
fi

BASE_URL="${OPENWRT_MIRROR:-https://downloads.openwrt.org}/releases/$VERSION/targets/$TARGET"
mkdir -p "$CACHE" "$WORK" "$IMAGES"
curl -fsSL --retry 3 -o "$CACHE/sha256sums.$VERSION.${TARGET//\//-}" "$BASE_URL/sha256sums"
SUMS="$CACHE/sha256sums.$VERSION.${TARGET//\//-}"
IB_FILE="$(awk '{sub(/^\*/, "", $2)} $2 ~ /^openwrt-imagebuilder-.*\.tar\.zst$/ {print $2}' "$SUMS")"
[ -n "$IB_FILE" ] || die "no Image Builder for $VERSION $TARGET"
IB_SUM="$(awk -v f="$IB_FILE" '{sub(/^\*/, "", $2)} $2 == f {print $1}' "$SUMS")"

if [ ! -f "$CACHE/$IB_FILE" ] || [ "$(sha256sum "$CACHE/$IB_FILE" | cut -d' ' -f1)" != "$IB_SUM" ]; then
	log "downloading $IB_FILE"
	curl -fsSL --retry 3 -o "$CACHE/$IB_FILE.part" "$BASE_URL/$IB_FILE"
	[ "$(sha256sum "$CACHE/$IB_FILE.part" | cut -d' ' -f1)" = "$IB_SUM" ] || die "Image Builder sha256 mismatch"
	mv "$CACHE/$IB_FILE.part" "$CACHE/$IB_FILE"
fi

IB="$WORK/${IB_FILE%.tar.zst}"
[ -d "$IB" ] || { log "extracting Image Builder"; tar -C "$WORK" --zstd -xf "$CACHE/$IB_FILE"; }

rm -f "$IB"/packages/nuci*.apk "$IB"/packages/rpcd-mod-nuci*.apk
cp "$REPO"/dist/feed/*.apk "$IB/packages/"

log "make image PACKAGES=\"$PACKAGES\""
rm -rf "$WORK/bin"
IMAGE_OPTIONS=()
[ -z "$ROOTFS_MIB" ] || IMAGE_OPTIONS+=("ROOTFS_PARTSIZE=$ROOTFS_MIB")
make -C "$IB" image PROFILE=generic PACKAGES="$PACKAGES" FILES="$FILES" \
	"${IMAGE_OPTIONS[@]}" BIN_DIR="$WORK/bin" > "$WORK/image.log" 2>&1 || { tail -40 "$WORK/image.log" >&2; die "make image failed"; }

SUFFIX=""
[ "$TARGET" = "x86/64" ] || SUFFIX="-armv8"
[ -z "$IMAGE_NAME" ] || SUFFIX="$SUFFIX-$IMAGE_NAME"
IMG="$(ls "$WORK"/bin/*-squashfs-combined*.img.gz | head -1)"
[ -n "$IMG" ] || die "no combined image produced"
if [ "$ASU" = 1 ]; then
	cp "$IMG" "$IMAGES/asu-$VERSION$SUFFIX.img.gz"
	log "wrote $IMAGES/asu-$VERSION$SUFFIX.img.gz"
	exit 0
fi
rc=0
# Write next to it and rename: a running lab VM keeps reading the old file
# (its qcow2 overlay is backed by it); rewriting it in place corrupts that VM.
OUT="$IMAGES/nuci-$VERSION$SUFFIX.img"
gzip -dc "$IMG" > "$OUT.new" 2>/dev/null || rc=$?
[ "$rc" -eq 0 ] || [ "$rc" -eq 2 ] || die "gzip failed ($rc)"
mv -f "$OUT.new" "$OUT"
log "wrote $OUT"
