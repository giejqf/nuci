<!-- SPDX-License-Identifier: Apache-2.0 -->

# ADR-0017: Run the native Basic Station generator with private permissions

Status: accepted, 2026-11-13.

Basic Station 2.0.6-r2 is a standalone USB/SX1302 gateway daemon. Its native
OpenWrt init script owns UCI-to-JSON generation, station identity derivation,
credential files and reload. It creates /tmp/basicstation and credential files
without selecting private permissions. NuCI must protect tokens/private keys
without copying this generator or implementing another gateway daemon.

Use an app-owned rc.common adapter which sets umask 077 before sourcing the
unchanged native init functions. The stock procd implementation consequently
runs with a private runtime directory and files, including generated/retrieved
credentials. Native configuration generation and daemon arguments stay intact.
Validate native option values/references independently, keep managed UCI private,
and expose only key-free status and bounded redacted logs. Public certificates
have narrow managed-file upload/read methods; they are saved immediately and
selected through staged UCI paths. Private keys and tokens use the host's staging
model. Preserve unknown options and existing certificate paths.

Record/disable native boot and adopt only verified procd-owned native instances.
A foreign manually running station must not be killed/adopted. The adapter keeps
native reload behavior; changes restart the daemon. Removing the app restores
native boot and transfers an active adapter to stock init with a private umask;
a stopped service stays stopped. Native init/binary, UCI configuration and user
certificate files remain intact. The stock init's own permissions apply again
on later boots after removal. Test all boot/running combinations and real local
LNS discovery/version exchange; physical LoRa radio traffic requires hardware.

Protocol reference: [Semtech LNS protocol](https://doc.sm.tc/station/tcproto.html).

Target probes confirm unchanged native JSON/credential bytes and separate procd
ownership under the adapter: the same synthetic credential is 0644 in the stock
0755 directory and 0600 in the adapter's 0700 directory. A private local WebSocket
LNS receives real discovery and version messages from the stock binary without
sending a radio configuration; no concentrator is needed for that protocol test.

The native binary selects umask 027 for its logs and credential backup/update
files, producing mode 0640 even when started with umask 077. Target TLS probes
confirm this behavior. The root-owned runtime directory remains 0700, so these
files remain private through directory traversal permissions; generated current
credentials and managed UCI are 0600. Verification checks this effective privacy
instead of changing the native binary or claiming every runtime file is 0600.
