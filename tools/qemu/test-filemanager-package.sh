#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Remove only manager-owned unfinished work; preserve committed files and base uploads.
set -euo pipefail
source "$(dirname "$0")/common.sh"
nuci_repo="$(cd "$(dirname "$0")/../.." && pwd)"
nuci_apk="$nuci_repo/dist/feed/nuci-app-filemanager-0.6.0-r1.apk"
[ -f "$nuci_apk" ] || { echo 'Build nuci-app-filemanager first' >&2; exit 1; }
lab_put /tmp "$nuci_apk"
nuci_fixture="/tmp/nuci-filemanager-package-$$"
lab_ssh "mkdir -m 700 '$nuci_fixture' && printf 'manager-canary' > '$nuci_fixture/manager' && printf 'base-canary' > '$nuci_fixture/base'"
cleanup_filemanager() {
 lab_ssh "if ! apk info -e nuci-app-filemanager >/dev/null 2>&1; then apk add --allow-untrusted /tmp/nuci-app-filemanager-0.6.0-r1.apk >/dev/null; fi; rm -rf '$nuci_fixture'" >/dev/null
}
trap cleanup_filemanager EXIT
export NUCI_ROOT_PASSWORD
NUCI_FILEMANAGER_PACKAGE_HOME="$nuci_fixture" node --input-type=module <<'JS'
const endpoint=`http://127.0.0.1:${process.env.NUCI_HTTP_PORT??'8080'}/ubus`;
async function call(sid,object,method,args){const r=await fetch(endpoint,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'call',params:[sid,object,method,args]})});const reply=await r.json();if(reply.error||reply.result?.[0])throw Error('File-manager package fixture RPC failed: '+method);return reply.result[1];}
const login=await call('0'.repeat(32),'session','login',{username:'root',password:process.env.NUCI_ROOT_PASSWORD}),sid=login.ubus_rpc_session,home=process.env.NUCI_FILEMANAGER_PACKAGE_HOME;
try{for(const [object,name]of[['nuci.filemanager','manager'],['nuci.filebrowser','base']]){const u=await call(sid,object,'upload_begin',{path:home+'/'+name,size:100,replace:true,mode:''});await call(sid,object,'upload_chunk',{id:u.id,offset:0,data:Buffer.from('unfinished').toString('base64')});}const info=await call(sid,'nuci.filemanager','stat',{path:home+'/manager'}),copy=await call(sid,'nuci.filemanager','duplicate',{path:info.path,to:home+'/published',revision:info.version});for(let n=0;n<200;n++){const s=await call(sid,'nuci.filemanager','copy_status',{id:copy.id});if(s.finished){if(!s.ok)throw Error('Package fixture copy failed');break;}await new Promise(r=>setTimeout(r,100));if(n===199)throw Error('Package fixture copy timeout');}console.log('Prepared isolated manager/base uploads and a published copy');}finally{await call(sid,'session','destroy',{});}
JS
lab_ssh "sh -s -- '$nuci_fixture'" <<'NUCI_FILEMANAGER_PACKAGE'
set -eu
nuci_dir="$1"
sha256sum "$nuci_dir/manager" "$nuci_dir/base" "$nuci_dir/published" > "$nuci_dir/before"
[ "$(find "$nuci_dir" -maxdepth 1 -name '.nuci-upload-*' | wc -l)" -eq 2 ]
apk del nuci-app-filemanager >/dev/null
sha256sum -c "$nuci_dir/before"
[ "$(find "$nuci_dir" -maxdepth 1 -name '.nuci-upload-*' | wc -l)" -eq 1 ]
[ ! -f /usr/share/nuci/apps/filemanager.json ]
[ ! -f /usr/share/rpcd/ucode/nuci-filemanager.uc ]
[ -f /usr/share/nuci/apps/filebrowser.json ]
ubus call nuci.filebrowser list '{"path":"/tmp","cursor":""}' >/dev/null
apk add --allow-untrusted /tmp/nuci-app-filemanager-0.6.0-r1.apk >/dev/null
sha256sum -c "$nuci_dir/before"
ubus call nuci.filemanager list '{"path":"/tmp","cursor":""}' >/dev/null
# The remaining base transfer is our fixture; remove its verified stage/state.
/usr/bin/ucode -e "import {records,drop} from 'nuci.app.filebrowser-state'; for(let m in records({})) if(m.path=='$nuci_dir/base') drop({},m.id,null);"
echo 'PASS: manager partial upload removed; base transfer and published bytes preserved; manager removed and restored'
NUCI_FILEMANAGER_PACKAGE
