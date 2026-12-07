<!-- SPDX-License-Identifier: Apache-2.0 -->

This app is a working NuCI SDK reference, independently implementing the
teaching features of the upstream Example app. It ships no LuCI code or runtime
and starts no daemon. Its isolated `/etc/config/nuci_example` is declared as a
package conffile, leaving both production router settings and LuCI's `example`
configuration separate.

Five accessible tabs demonstrate:

- A host-staged form with text, a boolean toggle, preset/custom selection,
  a masked demonstration password, a dynamic string list and numeric counters.
- A committed-value read-only projection which omits the password.
- Typed read-only RPC with counters, zero values, booleans, null, literal echo
  and server-side invalid-argument handling.
- A read-only table of a mixed scalar/list dataset.
- A grouped-section rendering of that same dataset.

All configuration edits use the host's staging/apply protocol. RPC reads create
fresh UCI cursors and expose only selected counters, never arbitrary configuration
options or the demonstration password. The echo method accepts at most 160
UTF-8 bytes and rejects NUL/line breaks. Both stored public text and RPC echo
render through Svelte's escaped text bindings. The three RPC methods are read-only;
only `nuci_example` UCI requires write permission. The demo config's read ACL
still permits direct UCI reading of its plaintext password option: use synthetic
data rather than actual credentials.

Source entry points: `src/index.ts` registers the page with `@nuci/app-kit`;
`src/Example.svelte` uses the public host context and NuCI UI components;
`src/api.ts` is the typed RPC boundary; `rpcd/ucode/nuci-example.uc` declares
method schemas; `rpcd/lib/nuci/app/example.uc` contains testable pure collectors;
`rpcd/acl.d/nuci-app-example.json` grants the narrow permissions; and
`feed/nuci-app-example/Makefile` packages the built island and protected demo file.
English/German/Chinese catalogs ship with the app. There are no runtime external
requests or sample shell commands.

Three ucode tests verify fresh projections, invalid/missing/zero counters,
password redaction, bounded mixed-type data and literal/UTF-8 echo validation.
Two frontend tests cover canonical counter and UTF-8/control bounds. The initial
QEMU browser round trip passes all five views, staged/persisted text/toggle/
custom selection/password/list/counters, committed data, refreshed RPC values,
markup escaping, handled RPC errors and accessibility of every view.
All four final installed-APK Chromium tests pass, including German/Chinese
catalogs, light/dark accessibility and real read-only configuration-write denials.
The all-view round trip above runs against the actual installed artifact.
A real APK removal/reinstallation preserves a custom demo value and its complete
configuration hash, removes/reinstalls the manifest/plugin and restores callable
RPC methods. Repeat with `tools/qemu/test-example-package.sh`. All six installed
files match source after resetting sample defaults. Production system/network/
firewall/uhttpd configuration hashes remain unchanged.

APK SHA-256:
`dce0e1360ed68ec6b6f3cdaaf074ba09aa4f898efdd943a95e3d3b82084ace4d`.
Entry: 34.8 KiB gzip. Full repository tests: 212 frontend and 336 ucode.
Strict types, lint, formatting, licenses, translations, syntax and size pass.
YAML loading is not included; the typed RPC examples use JSON.
