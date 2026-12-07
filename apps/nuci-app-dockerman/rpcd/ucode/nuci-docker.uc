// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,refresh,request,job,cancel,upload_begin,upload_chunk,transfer_get,transfer_remove,service,job_remove,console_begin,console_status,console_write,console_close} from 'nuci.app.docker';
function context(){return {uci:cursor()};}
function state(){let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}
return {'nuci.docker':methods({
 status:{call:state},refresh:{call:()=>refresh(context())},
 request:{args:{operation:'',payload:''},call:a=>request(context(),a.operation,a.payload)},
 job:{args:{id:''},call:a=>job(context(),a.id)},
 cancel:{args:{id:''},call:a=>cancel(context(),a.id)},
 job_remove:{args:{id:''},call:a=>job_remove(context(),a.id)},
 upload_begin:{args:{size:0},call:a=>upload_begin(context(),a.size)},
 upload_chunk:{args:{id:'',offset:0,data:''},call:a=>upload_chunk(context(),a.id,a.offset,a.data)},
 transfer_read:{args:{id:'',offset:0,length:0},call:a=>transfer_get(context(),a.id,a.offset,a.length)},
 transfer_remove:{args:{id:''},call:a=>transfer_remove(context(),a.id)},
 service:{args:{action:''},call:a=>service(context(),a.action)},
 console_begin:{args:{payload:''},call:a=>console_begin(context(),a.payload)},
 console_status:{args:{id:'',offset:0},call:a=>console_status(context(),a.id,a.offset)},
 console_write:{args:{id:'',data:''},call:a=>console_write(context(),a.id,a.data)},
 console_close:{args:{id:''},call:a=>console_close(context(),a.id)}
})};
