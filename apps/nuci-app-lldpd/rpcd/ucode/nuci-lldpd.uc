// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {connect} from 'ubus';
import {methods} from 'nuci.rpc';
import {status,service} from 'nuci.app.lldpd';
const bus=connect();function ctx(){return {uci:cursor(),ubus:bus};}
return {'nuci.lldpd':methods({status:{args:{},call:()=>status(ctx())},service:{args:{action:''},call:a=>service(ctx(),a.action)}})};
