// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,history} from 'nuci.app.apinger';
return {'nuci.apinger':methods({
 status:{call:()=>{let bus=connect();let out=status({ubus:bus,uci:cursor()});bus?.disconnect();return out;}},
 service:{args:{action:'start'},call:a=>service({uci:cursor()},a.action)},
 history:{args:{target:'',span:3600},call:a=>history({uci:cursor()},a.target,a.span)},
})};
