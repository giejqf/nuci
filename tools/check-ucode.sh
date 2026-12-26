#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Syntax-check every ucode file, look for regexes that match line by line
# (tools/ucode-regex.mjs) and for loose boot-link patterns. Native modules (ubus, uci, uloop) only exist
# on the router, so they are linked dynamically instead of resolved here.
set -eu
cd "$(dirname "$0")/.."
command -v ucode >/dev/null || { echo "ucode not found (see AGENTS.md §6)" >&2; exit 1; }
DYN="dynlink=ubus,dynlink=uci,dynlink=uloop"
APPLIBS=""
for d in "$PWD"/apps/nuci-app-*/rpcd/lib; do [ -d "$d" ] && APPLIBS="$APPLIBS -L $d"; done
rc=0
for f in rpcd/ucode/*.uc rpcd/test/*.test.uc apps/nuci-app-*/rpcd/ucode/*.uc apps/nuci-app-*/rpcd/test/*.test.uc; do
	[ -f "$f" ] || continue
	# shellcheck disable=SC2086
	ucode -L "$PWD/rpcd/lib" $APPLIBS -L "$PWD/rpcd/test" -c"$DYN" -o /dev/null "$f" || { echo "syntax error: $f" >&2; rc=1; }
done
# Shared libraries are modules: compile an importer for each one.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
for f in rpcd/lib/nuci/*.uc rpcd/test/harness.uc apps/nuci-app-*/rpcd/lib/nuci/app/*.uc; do
	[ -f "$f" ] || continue
	case "$f" in
		rpcd/lib/*) mod="nuci.$(basename "$f" .uc)" ;;
		apps/*) mod="nuci.app.$(basename "$f" .uc)" ;;
		*) mod="$(basename "$f" .uc)" ;;
	esac
	printf "import * as m from '%s';\n" "$mod" > "$tmp/check.uc"
	# shellcheck disable=SC2086
	ucode -L "$PWD/rpcd/lib" $APPLIBS -L "$PWD/rpcd/test" -c"$DYN" -o /dev/null "$tmp/check.uc" ||
		{ echo "syntax error: $f" >&2; rc=1; }
done
# ucode helper scripts shipped by apps (direct scripts and shell-launched .uc files).
for f in apps/nuci-app-*/root/usr/libexec/nuci/*; do
	[ -f "$f" ] || continue
	case "$f" in *.uc) ;; *) head -1 "$f" | grep -q '^#!/usr/bin/ucode' || continue ;; esac
	# shellcheck disable=SC2086
	ucode -L "$PWD/rpcd/lib" $APPLIBS -c"$DYN" -o /dev/null "$f" || { echo "syntax error: $f" >&2; rc=1; }
done
# uhttpd-mod-ucode compiles handlers in template mode.
for f in server/*.uc; do
	[ -f "$f" ] || continue
	ucode -L "$PWD/rpcd/lib" -T -c"$DYN" -o /dev/null "$f" || { echo "syntax error: $f" >&2; rc=1; }
done
node tools/ucode-regex.mjs --check || rc=1
# `S*name` also matches the link of `nuci-name`, so the page shows a wrong boot state.
if grep -rnE 'rc\.d/[SK]\*' rpcd/lib rpcd/ucode server apps/nuci-app-*/rpcd/lib apps/nuci-app-*/rpcd/ucode apps/nuci-app-*/root; then
	echo "use rc.d/S[0-9][0-9]<name> instead of rc.d/S*<name>" >&2
	rc=1
fi
[ "$rc" -eq 0 ] && echo "ucode syntax ok"
exit "$rc"
