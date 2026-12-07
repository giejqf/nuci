// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,enroll} from 'nuci.app.csshnpd';
function with_bus(fn){let bus=connect();let out=fn({uci:cursor(),ubus:bus});bus?.disconnect();return out;}
return {'nuci.csshnpd':methods({status:{call:()=>with_bus(status)},service:{args:{action:'restart'},call:a=>with_bus(c=>service(c,a.action))},enroll:{args:{section:''},call:a=>with_bus(c=>enroll(c,a.section))}})};
