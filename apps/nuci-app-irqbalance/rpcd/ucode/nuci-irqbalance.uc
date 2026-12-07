// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service} from 'nuci.app.irqbalance';
return {'nuci.irqbalance':methods({
 status:{args:{},call:()=>{let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}},
 service:{args:{action:''},call:a=>service({uci:cursor()},a.action)}
})};
