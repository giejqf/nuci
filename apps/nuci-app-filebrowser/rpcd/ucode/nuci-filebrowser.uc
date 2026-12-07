// SPDX-License-Identifier: Apache-2.0
'use strict';
import {methods} from 'nuci.rpc';
import {list,info,read_range,upload_begin,upload_chunk,upload_finish,upload_abort,remove,make_directory,move} from 'nuci.app.filebrowser';
return {'nuci.filebrowser':methods({
 list:{args:{path:'',cursor:''},call:a=>list({},a.path,a.cursor)},
 stat:{args:{path:''},call:a=>info({},a.path)},
 read:{args:{ubus_rpc_session:'',path:'',offset:0,length:0,revision:''},call:a=>read_range({},a.ubus_rpc_session,a.path,a.offset,a.length,a.revision)},
 upload_begin:{args:{ubus_rpc_session:'',path:'',size:0,replace:false,mode:''},call:a=>upload_begin({},a.ubus_rpc_session,a.path,a.size,a.replace,a.mode)},
 upload_chunk:{args:{ubus_rpc_session:'',id:'',offset:0,data:''},call:a=>upload_chunk({},a.ubus_rpc_session,a.id,a.offset,a.data)},
 upload_finish:{args:{ubus_rpc_session:'',id:''},call:a=>upload_finish({},a.ubus_rpc_session,a.id)},
 upload_abort:{args:{ubus_rpc_session:'',id:''},call:a=>upload_abort({},a.ubus_rpc_session,a.id)},
 remove:{args:{path:'',revision:''},call:a=>remove({},a.path,a.revision)},
 mkdir:{args:{path:''},call:a=>make_directory({},a.path)},
 rename:{args:{path:'',to:'',revision:''},call:a=>move({},a.path,a.to,a.revision)}
})};
