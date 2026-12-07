// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {connect} from 'ubus';
import {methods} from 'nuci.rpc';
import {status,service,tunnel} from 'nuci.app.libreswan';
const bus=connect();function ctx(){return {uci:cursor(),ubus:bus};}
return {'nuci.libreswan':methods({status:{args:{},call:()=>status(ctx())},service:{args:{action:''},call:r=>service(ctx(),r.action)},tunnel:{args:{id:'',action:''},call:r=>tunnel(ctx(),r.id,r.action)}})};
