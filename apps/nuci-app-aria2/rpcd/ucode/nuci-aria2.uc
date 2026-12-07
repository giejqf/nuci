// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,report} from 'nuci.app.aria2';
return {'nuci.aria2':methods({
 status:{call:()=>{let bus=connect();let out=status({ubus:bus,uci:cursor()});bus?.disconnect();return out;}},
 service:{args:{action:'start'},call:a=>service({uci:cursor()},a.action)},
 report:{args:{instance:'',kind:'system'},call:a=>report({uci:cursor()},a.instance,a.kind)},
})};
