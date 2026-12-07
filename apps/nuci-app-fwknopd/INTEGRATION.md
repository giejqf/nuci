<!-- SPDX-License-Identifier: Apache-2.0 -->

The independent fwknopd app retains the native foreground procd service. Its
stock UCI reload rewrites files without reloading keys when argv is unchanged;
an installed-APK test proves old keys still authorize after apply. A small
procd marker therefore restarts only an already-running native daemon after
configuration changes. Stopped services and native boot choices are preserved.
No replacement daemon/controller or configuration generator is installed. Configuration
uses host staging and declares fwknopd as connectivity-affecting (ADR-0009).
Native raw-file mode is preserved; the app can inspect access.conf and bounded
included files/key files/folders within canonical /etc/fwknop paths without
editing those files.

The form covers native global/network/config/access sections, plain/base64
symmetric and HMAC keys, source/destination restrictions, exact TCP/UDP ports,
timeouts, explicit source-address requirements, optional remote command
execution, capture device, packet age, forwarded access and NAT DNS. Unknown
single-line native options are preserved. Native UCI requires the global section
to come first; the form can stage missing sections and repair that order.

The backend validates committed UCI before start/restart. Known fields use
native-compatible bounded values; access lists support IPv4 and CIDR /1–/32,
with ANY for all addresses. Port ranges are unsupported by the native parser.
Keys exclude placeholders and semicolon comment delimiters, use canonical
base64 where selected, and must differ between encryption and HMAC. Native
key generation returns new material for local staging, never writes it directly.
Status does not expose keys or process arguments.

QR encoding uses private files and fixed timed argv, with no keys in the process
list. OpenWrt qrencode 4.1.1 is built without PNG output. Use compact inline SVG,
strip the native provenance header, validate the document and display it through
an image data URI. No arbitrary SVG is inserted into the DOM. QR codes contain
secret client key material and are generated explicitly. Native access-file
inspection is capped at 32 files, depth eight, 256 KiB and 32 stanzas; folders
are scanned with a bounded directory iterator. Repeated key-file includes work,
while canonical escapes and cycles are skipped and reported.

A native loopback probe confirms config parsing, encrypted/HMAC SPA, temporary
HTTP access through an actual nft-backed iptables rule, and three-second expiry.
The client needs an explicit -E path with --no-home-dir even with --no-save-args.
The HTTP canary must be world-readable; keys and configurations remain private.


Verified with the installed SDK APK on ARM QEMU: seven ucode and two frontend
tests, four Chromium tests and all four native boot/running package lifecycle
combinations pass. The browser exercises staged key generation, real SVG QR
rendering, wrong-HMAC denial, encrypted SPA allowing a real HTTP request,
expiry, allowed-port restrictions, key rotation rejecting the old key, native
raw includes, boot controls and apply while stopped. Apply timing confirms the
longer connectivity settle window. German/dark, Chinese/light accessibility and
real read-only service/key-generation/UCI denials pass.

The marker holds the native init lock across its running check and restart,
serializing generation with native triggers and manual stop/start. Native boot
status matches only the native service, excluding the marker's similarly named
symlink. Package removal preserves native PID/boot/config/init/firewall state
and removes the marker/init/plugin. Repeat with
`tools/qemu/test-fwknopd-package.sh`.

All six payload files match source; seven recorded calls cover all five methods.
Native configuration is restored, the native daemon is stopped/boot disabled,
and owned HTTP listeners, chains, includes, QR/key files and fixtures are removed.
Entry: 38.0 KiB gzip. Repository tests: 219 frontend and 361 ucode. Full lint,
formatting, licenses, translations, syntax, strict types, build and size pass.
APK SHA-256: `1eae6396e40909b419eb148b8b41badca61dec17a13a26fa838a313edbeeff93`.

WAN, forwarded/NAT access, NAT DNS, replay/age rejection, GPG, remote command
execution and physical Android scanning remain untested. Plain keys are
printable ASCII without whitespace/semicolons; base64 supports binary material.
The init integration is verified against the stock 25.12 native service.
