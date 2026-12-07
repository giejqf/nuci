// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,report} from 'nuci.app.bmx7';
return {'nuci.bmx7':methods({status:{call:()=>{let bus=connect();let out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}},service:{args:{action:'start'},call:a=>service({uci:cursor()},a.action)},report:{call:()=>report({})}})};
