// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,report} from 'nuci.app.dump1090';
function state(){let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}
return {'nuci.dump1090':methods({status:{call:state},service:{args:{action:''},call:a=>service({uci:cursor()},a.action)},report:{call:()=>report({uci:cursor()})}})};
