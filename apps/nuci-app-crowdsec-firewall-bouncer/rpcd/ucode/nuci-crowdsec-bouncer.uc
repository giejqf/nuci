// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service} from 'nuci.app.crowdsec_bouncer';
function with_bus(fn){let b=connect(),out=fn({uci:cursor(),ubus:b});b?.disconnect();return out;}
return {'nuci.crowdsec-bouncer':methods({status:{call:()=>with_bus(status)},service:{args:{action:''},call:a=>service({uci:cursor()},a.action)}})};
