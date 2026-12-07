// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,genkey,custom,qr} from 'nuci.app.fwknopd';
return {'nuci.fwknopd':methods({
 status:{args:{},call:()=>{let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}},
 service:{args:{action:''},call:a=>service({uci:cursor()},a.action)},
 genkey:{args:{},call:()=>genkey({})},
 custom:{args:{},call:()=>custom({})},
 qr:{args:{key_kind:'',key:'',hmac_kind:'',hmac:''},call:a=>qr({},a.key_kind,a.key,a.hmac_kind,a.hmac)}
})};
