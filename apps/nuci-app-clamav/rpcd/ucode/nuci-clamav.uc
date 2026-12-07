// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,scan,update,report} from 'nuci.app.clamav';
function with_bus(fn){let bus=connect();let out=fn({ubus:bus,uci:cursor()});bus?.disconnect();return out;}
return {'nuci.clamav':methods({status:{call:()=>with_bus(status)},service:{args:{service:'clamav',action:'start'},call:a=>with_bus(c=>service(c,a.service,a.action))},scan:{args:{path:'/mnt'},call:a=>with_bus(c=>scan(c,a.path))},update:{call:()=>with_bus(update)},report:{args:{service:'clamav',kind:'log'},call:a=>report({uci:cursor()},a.service,a.kind)}})};
