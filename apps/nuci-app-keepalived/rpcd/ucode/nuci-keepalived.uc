// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,snapshot,file_get,file_set} from 'nuci.app.keepalived';
return {'nuci.keepalived':methods({
 status:{args:{},call:()=>{let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}},
 service:{args:{action:''},call:a=>service({uci:cursor()},a.action)},
 snapshot:{args:{},call:()=>snapshot({})},
 notification_get:{args:{},call:()=>file_get({},'notification','')},
 file_get:{args:{kind:'',name:''},call:a=>file_get({},a.kind,a.name)},
 file_set:{args:{kind:'',name:'',text:'',revision:''},call:a=>file_set({},a.kind,a.name,a.text,a.revision)}
})};
