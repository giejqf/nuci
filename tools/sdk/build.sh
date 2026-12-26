#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Build the NuCI .apk packages from feed/ with the OpenWrt 25.12 SDK.
# Output: dist/feed/*.apk. Requires `pnpm build` first (nuci-base ships the SPA).
#
# Env: NUCI_SDK_VERSION (default tools/openwrt-version), NUCI_SDK_TARGET (default x86/64),
#      NUCI_SDK_DOCKER=0 to force running the SDK natively,
#      NUCI_SRC=<dir> to package another checkout (e.g. a frozen worktree)
#      while the SDK cache and dist/feed stay in this repo.
#      NUCI_SDK_PACKAGES="nuci-app-foo nuci-app-bar" optionally builds only
#      those feed packages and preserves the other output packages.
#      NUCI_SDK_JOBS=<n> packages built at a time (default 4).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
VERSION="${NUCI_SDK_VERSION:-${OPENWRT_VERSION:-$(cat "$REPO/tools/openwrt-version")}}"
TARGET="${NUCI_SDK_TARGET:-x86/64}"
CACHE="$REPO/tools/sdk/cache"
WORK="$REPO/tools/sdk/work"
OUT="$REPO/dist/feed"
SRC="$(cd "${NUCI_SRC:-$REPO}" && pwd)"
log() { printf '[sdk] %s\n' "$*" >&2; }
die() { printf '[sdk] error: %s\n' "$*" >&2; exit 1; }

# Core packages plus every first-party app, or an explicit validated selection.
PACKAGES=()
if [ -n "${NUCI_SDK_PACKAGES:-}" ]; then
	read -r -a PACKAGES <<< "$NUCI_SDK_PACKAGES"
	[ "${#PACKAGES[@]}" -gt 0 ] || die "empty package selection"
	for p in "${PACKAGES[@]}"; do
		[[ "$p" =~ ^[a-z0-9][a-z0-9+-]*$ ]] && [ -f "$SRC/feed/$p/Makefile" ] || die "unknown NuCI package: $p"
	done
else
	PACKAGES=(rpcd-mod-nuci nuci-base nuci)
	for d in "$SRC"/feed/nuci-app-*/; do [ -f "$d/Makefile" ] && PACKAGES+=("$(basename "$d")"); done
fi

[ -f "$SRC/apps/web/dist/index.html" ] || die "run 'pnpm build' first (in $SRC)"

# The SDK's prebuilt host tools are x86_64 Linux binaries.
if [ "$(uname -m)" != "x86_64" ] && [ "${NUCI_SDK_DOCKER:-1}" = 1 ] && [ -z "${NUCI_SDK_IN_DOCKER:-}" ]; then
	command -v docker >/dev/null || die "non-x86_64 host needs docker (with binfmt qemu-x86_64)"
	log "non-x86_64 host: running the SDK in an amd64 container"
	docker build -q --platform linux/amd64 -t nuci-sdk-builder "$REPO/tools/sdk" >/dev/null
	exec docker run --rm --init --platform linux/amd64 \
		--user "$(id -u):$(id -g)" -e HOME=/tmp -e NUCI_SDK_IN_DOCKER=1 \
		-e NUCI_SDK_VERSION="$VERSION" -e NUCI_SDK_TARGET="$TARGET" -e NUCI_SRC="$SRC" \
		-e NUCI_SDK_PACKAGES="${NUCI_SDK_PACKAGES:-}" -e NUCI_SDK_JOBS="${NUCI_SDK_JOBS:-4}" \
		-v "$REPO:$REPO" -v "$SRC:$SRC" -w "$REPO" nuci-sdk-builder "$REPO/tools/sdk/build.sh"
fi

BASE_URL="${OPENWRT_MIRROR:-https://downloads.openwrt.org}/releases/$VERSION/targets/$TARGET"
mkdir -p "$CACHE" "$WORK" "$OUT"

curl -fsSL --retry 3 -o "$CACHE/sha256sums.$VERSION" "$BASE_URL/sha256sums"
SDK_FILE="$(awk '{sub(/^\*/, "", $2)} $2 ~ /^openwrt-sdk-.*\.tar\.zst$/ {print $2}' "$CACHE/sha256sums.$VERSION")"
[ -n "$SDK_FILE" ] || die "no SDK listed for $VERSION $TARGET"
SDK_SUM="$(awk -v f="$SDK_FILE" '{sub(/^\*/, "", $2)} $2 == f {print $1}' "$CACHE/sha256sums.$VERSION")"

if [ ! -f "$CACHE/$SDK_FILE" ] || [ "$(sha256sum "$CACHE/$SDK_FILE" | cut -d' ' -f1)" != "$SDK_SUM" ]; then
	log "downloading $SDK_FILE"
	curl -fsSL --retry 3 -o "$CACHE/$SDK_FILE.part" "$BASE_URL/$SDK_FILE"
	[ "$(sha256sum "$CACHE/$SDK_FILE.part" | cut -d' ' -f1)" = "$SDK_SUM" ] || die "SDK sha256 mismatch"
	mv "$CACHE/$SDK_FILE.part" "$CACHE/$SDK_FILE"
fi

SDK="$WORK/${SDK_FILE%.tar.zst}"
if [ ! -d "$SDK" ]; then
	log "extracting SDK"
	tar -C "$WORK" --zstd -xf "$CACHE/$SDK_FILE"
fi

cd "$SDK"
printf 'src-link nuci %s/feed\n' "$SRC" > feeds.conf
./scripts/feeds update nuci >/dev/null
# Cached indexes can miss newly added package directories.
./scripts/feeds update -i nuci >/dev/null
./scripts/feeds install -a -p nuci >/dev/null
for p in "${PACKAGES[@]}"; do
	[ -f "package/feeds/nuci/$p/Makefile" ] || die "feed did not index selected package: $p"
done

{
	for p in "${PACKAGES[@]}"; do echo "CONFIG_PACKAGE_$p=m"; done
} >> .config
make defconfig >/dev/null

# NuCI ships prebuilt JS and ucode: no native headers or compiler dependencies.
# After indexing/configuration, invoke the SDK's package rules directly instead
# of rescanning its whole dependency graph for every clean and compile target.
# APK runtime DEPENDS metadata is preserved and checked by apk at installation.
: > "$WORK/build.log"
LOGS="$(mktemp -d "$WORK/logs.XXXXXX")"
trap 'rm -rf "$LOGS"' EXIT
build_one() {
	make -r -C "package/feeds/nuci/$1" TOPDIR="$SDK" \
		BUILD_SUBDIR="package/feeds/nuci/$1" BUILD_VARIANT= ALL_VARIANTS= \
		NUCI_SRC="$SRC" clean compile -j1 V=s > "$LOGS/$1.log" 2>&1 && : > "$LOGS/$1.ok"
}
# The first one alone: it fills caches that the others share.
JOBS="${NUCI_SDK_JOBS:-4}"
for p in "${PACKAGES[@]}"; do
	[ "$p" = "${PACKAGES[1]:-}" ] && wait
	while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do wait -n || true; done
	log "building $p"
	build_one "$p" &
done
wait || true
failed=()
for p in "${PACKAGES[@]}"; do
	cat "$LOGS/$p.log" >> "$WORK/build.log"
	[ -f "$LOGS/$p.ok" ] || { tail -40 "$LOGS/$p.log" >&2; failed+=("$p"); }
done
[ "${#failed[@]}" -eq 0 ] || die "build failed for ${failed[*]} (log: $WORK/build.log)"

# Full builds discard obsolete output packages; selections preserve other packages.
if [ -z "${NUCI_SDK_PACKAGES:-}" ]; then rm -f "$OUT"/*.apk; fi
for p in "${PACKAGES[@]}"; do
	find "$OUT" -maxdepth 1 -name "$p-[0-9]*.apk" -delete
	find bin/packages -path "*/nuci/$p-[0-9]*.apk" -exec cp {} "$OUT/" \;
	[ -n "$(find "$OUT" -maxdepth 1 -name "$p-[0-9]*.apk" -print -quit)" ] || die "no package produced for $p"
done
ls -1 "$OUT"/*.apk >/dev/null 2>&1 || die "no packages produced"
log "packages:"
for p in "${PACKAGES[@]}"; do ls -l "$OUT/$p-"[0-9]*.apk >&2; done
