#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# The UI must not replace or interrupt the stock measurement runner/scheduler.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-librespeed-0.6.0-r1.apk"
[ -f "$nuci_apk" ]
lab_put /tmp "$nuci_apk"
# librespeed-common r9 measures over a real interface and refuses loopback, so
# the server runs on this machine: 10.0.2.2 on the router's wan.
nuci_port="${NUCI_LIBRESPEED_PORT:-8989}"
node --input-type=module - "$nuci_port" <<'NUCI_LIBRESPEED_SERVER' &
import { createServer } from 'node:http';
const block = Buffer.alloc(1 << 20, 0x5a);
createServer((req, res) => {
	const url = new URL(req.url, 'http://x');
	for (const stream of [req, res]) stream.on('error', () => {});
	if (url.pathname === '/servers.json')
		return res.end(JSON.stringify([{ id: 1, name: 'NuCI Local LibreSpeed', server: `http://${req.headers.host}/`, dlURL: 'garbage', ulURL: 'empty', pingURL: 'empty', getIpURL: 'getIP' }]));
	if (url.pathname === '/garbage') {
		let left = Number(url.searchParams.get('ckSize') ?? 4);
		const more = () => {
			while (left-- > 0) if (!res.write(block)) return void res.once('drain', more);
			res.end();
		};
		return more();
	}
	if (url.pathname === '/getIP') return res.end('{"processedString":"local"}');
	req.resume();
	req.on('end', () => res.end());
}).listen(Number(process.argv[2]), '127.0.0.1');
NUCI_LIBRESPEED_SERVER
nuci_server=$!
trap 'kill "$nuci_server" 2>/dev/null || true' EXIT

lab_ssh "NUCI_SERVER=http://10.0.2.2:$nuci_port sh -s" <<'NUCI_LIBRESPEED_PACKAGE'
set -eu
umask 077
nuci_home=/tmp/nuci-librespeed-package
[ ! -e "$nuci_home" ]
[ "$(ubus call librespeed status | jsonfilter -e '@.running')" = false ]
mkdir -m 700 "$nuci_home"
cp -p /etc/config/librespeed "$nuci_home/config"
if [ -e /etc/crontabs/root ];then cp -p /etc/crontabs/root "$nuci_home/crontab";fi
if [ -d /tmp/librespeed ];then cp -pr /tmp/librespeed "$nuci_home/state";fi
wait_idle() {
 n=0
 while [ "$(ubus call librespeed status | jsonfilter -e '@.running')" != false ];do ubus call librespeed stop >/dev/null || true;n=$((n+1));[ "$n" -le 20 ] || return 1;sleep 1;done
}
cleanup() {
 ubus call librespeed stop >/dev/null || true
 wait_idle || true
 if ! apk info -e nuci-app-librespeed >/dev/null 2>&1;then apk add --allow-untrusted /tmp/nuci-app-librespeed-0.6.0-r1.apk >/dev/null;fi
 cp -p "$nuci_home/config" /etc/config/librespeed
 /etc/init.d/librespeed start >/dev/null
 if [ -f "$nuci_home/crontab" ];then cp -p "$nuci_home/crontab" /etc/crontabs/root;else rm -f /etc/crontabs/root;fi
 /etc/init.d/cron restart >/dev/null
 rm -rf /tmp/librespeed
 if [ -d "$nuci_home/state" ];then cp -pr "$nuci_home/state" /tmp/librespeed;fi
 rm -rf "$nuci_home"
}
trap cleanup EXIT INT TERM
uci set librespeed.main.interface=wan
uci set librespeed.main.server=1
uci set librespeed.main.scheme=http
uci set librespeed.main.server_list="$NUCI_SERVER/servers.json"
uci set librespeed.schedule.enabled=0
uci set librespeed.history.enabled=1
uci set librespeed.history.path="$nuci_home/history.jsonl"
uci set librespeed.history.archive_path=''
uci commit librespeed
/etc/init.d/librespeed start >/dev/null
printf '%s\n' '# NuCI package preservation canary' >> /etc/crontabs/root
printf '%s\n' '{"epoch":1,"download_mbps":10,"upload_mbps":5,"ping_ms":1,"jitter_ms":0.1}' > "$nuci_home/history.jsonl"
sha256sum /etc/config/librespeed /etc/init.d/librespeed /etc/crontabs/root /usr/libexec/librespeed-run /usr/libexec/librespeed-aggregate /usr/share/rpcd/ucode/librespeed.uc "$nuci_home/history.jsonl" /etc/config/network /etc/config/wireless /etc/config/firewall /etc/config/dhcp /etc/config/uhttpd > "$nuci_home/before.sha"
for active in 0 1;do
 for cycle in 1 2;do
  if [ "$active" = 1 ];then
   ubus call librespeed start >/dev/null
   n=0
   while [ "$(ubus call librespeed status | jsonfilter -e '@.running')" != true ];do n=$((n+1));[ "$n" -le 10 ] || exit 1;sleep 1;done
   n=0
   pid="$(ubus call librespeed status | jsonfilter -e '@.pid' || true)"
   while [ -z "$pid" ];do n=$((n+1));[ "$n" -le 10 ] || exit 1;sleep 1;pid="$(ubus call librespeed status | jsonfilter -e '@.pid' || true)";done
   n=0
   client="$(pidof librespeed-cli || true)"
   while [ -z "$client" ];do n=$((n+1));[ "$n" -le 10 ] || exit 1;sleep 1;client="$(pidof librespeed-cli || true)";done
   [ -n "$client" ]
  fi
  apk del nuci-app-librespeed >/dev/null
  [ ! -e /usr/share/nuci/apps/librespeed.json ]
  [ ! -e /usr/share/rpcd/acl.d/nuci-app-librespeed.json ]
  if [ "$active" = 1 ];then kill -0 "$pid";[ "$(pidof librespeed-cli)" = "$client" ];fi
  sha256sum -c "$nuci_home/before.sha" >/dev/null
  apk add --allow-untrusted /tmp/nuci-app-librespeed-0.6.0-r1.apk >/dev/null
  if [ "$active" = 1 ];then
   [ "$(ubus call librespeed status | jsonfilter -e '@.running')" = true ]
   [ "$(ubus call librespeed status | jsonfilter -e '@.pid')" = "$pid" ]
   [ "$(pidof librespeed-cli)" = "$client" ]
   ubus call librespeed stop >/dev/null
   wait_idle
  else
   [ "$(ubus call librespeed status | jsonfilter -e '@.running')" = false ]
  fi
  sha256sum -c "$nuci_home/before.sha" >/dev/null
  echo "PASS active=$active cycle=$cycle: native runner/client ownership, config, cron, history, backend and core hashes preserved"
 done
done
NUCI_LIBRESPEED_PACKAGE
