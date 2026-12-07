// SPDX-License-Identifier: Apache-2.0
'use strict';
import {connect} from 'ubus';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,service} from 'nuci.app.email';
import {upload,prune_files} from 'nuci.app.email-files';
function state(){let bus=connect(),out=status({uci:cursor(),ubus:bus});bus?.disconnect();return out;}
return {'nuci.email':methods({status:{call:state},service:{args:{action:''},call:a=>service({uci:cursor()},a.action)},upload:{args:{section:'',role:'',data:''},call:a=>upload({uci:cursor()},a.section,a.role,a.data)},prune_files:{call:()=>prune_files({uci:cursor()})}})};
