// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,info,service,template_get,template_set} from 'nuci.app.ksmbd';
return {'nuci.ksmbd':methods({
 status:{args:{},call:()=>{let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}},
 info:{args:{},call:()=>info({})},
 service:{args:{action:''},call:a=>service({uci:cursor()},a.action)},
 template_get:{args:{},call:()=>template_get({})},
 template_set:{args:{text:'',revision:''},call:a=>template_set({},a.text,a.revision)}
})};
