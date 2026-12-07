// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service,client} from 'nuci.app.coovachilli';
function with_bus(fn){let b=connect(),out=fn({uci:cursor(),ubus:b});b?.disconnect();return out;}
return {'nuci.coovachilli':methods({status:{args:{id:''},call:a=>with_bus(c=>status(c,a.id))},service:{args:{action:''},call:a=>service({uci:cursor()},a.action)},client:{args:{id:'',mac:'',action:''},call:a=>client({uci:cursor()},a.id,a.mac,a.action)}})};
