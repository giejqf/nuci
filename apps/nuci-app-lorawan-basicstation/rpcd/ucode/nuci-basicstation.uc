// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {connect} from 'ubus';
import {methods} from 'nuci.rpc';
import {status,log,service,certificate_get,certificate_set} from 'nuci.app.basicstation';
const bus=connect();function ctx(){return {uci:cursor(),ubus:bus};}
return {'nuci.basicstation':methods({status:{args:{},call:()=>status(ctx())},log:{args:{},call:()=>log(ctx())},service:{args:{action:''},call:a=>service(ctx(),a.action)},certificate_get:{args:{kind:''},call:a=>certificate_get(ctx(),a.kind)},certificate_set:{args:{kind:'',text:'',revision:''},call:a=>certificate_set(ctx(),a.kind,a.text,a.revision)}})};
