// SPDX-License-Identifier: Apache-2.0
'use strict';
import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, service, report, domains, write_domains } from 'nuci.app.antiblock';
return {'nuci.antiblock':methods({
 status:{call:()=>{let bus=connect();let result=status({ubus:bus,uci:cursor()});bus?.disconnect();return result;}},
 service:{args:{action:'start'},call:a=>service({uci:cursor()},a.action)},
 report:{args:{kind:'log'},call:a=>report(null,a.kind)},
 domains:{args:{name:''},call:a=>domains(null,a.name)},
 write_domains:{args:{name:'',text:''},call:a=>write_domains(null,a.name,a.text)},
})};
