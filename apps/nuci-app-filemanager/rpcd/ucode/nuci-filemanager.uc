// SPDX-License-Identifier: Apache-2.0
'use strict';
import {methods} from 'nuci.rpc';
import {list,info,read_range,upload_chunk,upload_finish,upload_abort,remove,make_directory,move} from 'nuci.app.filebrowser';
import {begin,edit_begin,properties,duplicate,copy_status,copy_cancel,accounts} from 'nuci.app.filemanager';
return {'nuci.filemanager':methods({
 accounts:{args:{},call:()=>accounts({})},
 edit_begin:{args:{ubus_rpc_session:'',path:'',revision:'',size:0},call:a=>edit_begin({},a.ubus_rpc_session,a.path,a.revision,a.size)},
 properties:{args:{ubus_rpc_session:'',path:'',revision:'',mode:'',uid:0,gid:0},call:a=>properties({},a.ubus_rpc_session,a.path,a.revision,a.mode,a.uid,a.gid)},
 duplicate:{args:{ubus_rpc_session:'',path:'',to:'',revision:''},call:a=>duplicate({},a.ubus_rpc_session,a.path,a.to,a.revision)},
 copy_status:{args:{ubus_rpc_session:'',id:''},call:a=>copy_status({},a.ubus_rpc_session,a.id)},
 copy_cancel:{args:{ubus_rpc_session:'',id:''},call:a=>copy_cancel({},a.ubus_rpc_session,a.id)},
 list:{args:{path:'',cursor:''},call:a=>list({},a.path,a.cursor)},
 stat:{args:{path:''},call:a=>info({},a.path)},
 read:{args:{ubus_rpc_session:'',path:'',offset:0,length:0,revision:''},call:a=>read_range({},a.ubus_rpc_session,a.path,a.offset,a.length,a.revision)},
 upload_begin:{args:{ubus_rpc_session:'',path:'',size:0,replace:false,mode:''},call:a=>begin({},a.ubus_rpc_session,a.path,a.size,a.replace,a.mode)},
 upload_chunk:{args:{ubus_rpc_session:'',id:'',offset:0,data:''},call:a=>upload_chunk({},a.ubus_rpc_session,a.id,a.offset,a.data)},
 upload_finish:{args:{ubus_rpc_session:'',id:''},call:a=>upload_finish({},a.ubus_rpc_session,a.id)},
 upload_abort:{args:{ubus_rpc_session:'',id:''},call:a=>upload_abort({},a.ubus_rpc_session,a.id)},
 remove:{args:{path:'',revision:''},call:a=>remove({},a.path,a.revision)},
 mkdir:{args:{path:''},call:a=>make_directory({},a.path)},
 rename:{args:{path:'',to:'',revision:''},call:a=>move({},a.path,a.to,a.revision)}
})};
