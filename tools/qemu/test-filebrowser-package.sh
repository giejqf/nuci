#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Removing the UI discards unfinished app-owned uploads, never committed data.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-filebrowser-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-filebrowser first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
nuci_fixture="/tmp/nuci-filebrowser-package-$$"
lab_ssh "mkdir -m 700 '$nuci_fixture' && printf 'committed-canary' > '$nuci_fixture/keep.bin'"
cleanup_filebrowser() {
 lab_ssh "if ! apk info -e nuci-app-filebrowser >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-filebrowser-0.6.0-r1.apk >/dev/null; fi; rm -rf '$nuci_fixture'" >/dev/null
}
trap cleanup_filebrowser EXIT
export NUCI_ROOT_PASSWORD
NUCI_FILEBROWSER_PACKAGE_HOME="$nuci_fixture" node --input-type=module <<'JS'
const endpoint=`http://127.0.0.1:${process.env.NUCI_HTTP_PORT??'8080'}/ubus`;
async function call(sid,object,method,args){const r=await fetch(endpoint,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'call',params:[sid,object,method,args]})});const reply=await r.json();if(reply.error||reply.result?.[0])throw Error('File-browser package fixture RPC failed');return reply.result[1];}
const login=await call('0'.repeat(32),'session','login',{username:'root',password:process.env.NUCI_ROOT_PASSWORD}),sid=login.ubus_rpc_session;
try{const u=await call(sid,'nuci.filebrowser','upload_begin',{path:process.env.NUCI_FILEBROWSER_PACKAGE_HOME+'/keep.bin',size:100,replace:true,mode:''});await call(sid,'nuci.filebrowser','upload_chunk',{id:u.id,offset:0,data:Buffer.from('unfinished').toString('base64')});console.log('Created an unfinished replacement for the owned canary');}finally{await call(sid,'session','destroy',{});}
JS
lab_ssh "sh -s -- '$nuci_fixture'" <<'NUCI_FILEBROWSER_PACKAGE'
set -eu
nuci_dir="$1"
sha256sum "$nuci_dir/keep.bin" > "$nuci_dir/before"
[ "$(find "$nuci_dir" -maxdepth 1 -name '.nuci-upload-*' | wc -l)" -eq 1 ]
apk del nuci-app-filebrowser >/dev/null
sha256sum -c "$nuci_dir/before"
[ "$(find "$nuci_dir" -maxdepth 1 -name '.nuci-upload-*' | wc -l)" -eq 0 ]
[ ! -f /usr/share/nuci/apps/filebrowser.json ]
[ ! -f /usr/share/rpcd/ucode/nuci-filebrowser.uc ]
apk add --allow-untrusted /tmp/nuci-app-filebrowser-0.6.0-r1.apk >/dev/null
sha256sum -c "$nuci_dir/before"
ubus call nuci.filebrowser list '{"path":"/tmp","cursor":""}' >/dev/null
echo 'PASS: incomplete replacement removed, committed bytes preserved; manifest/plugin removed and restored'
NUCI_FILEBROWSER_PACKAGE
