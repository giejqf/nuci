// SPDX-License-Identifier: Apache-2.0
'use strict';
import { readfile } from 'fs';
import { test, eq, here, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, service } from 'nuci.app.adguardhome';
import { RUNNER } from 'nuci.job';
const fixtures=here()+'/../../apps/nuci-app-adguardhome/rpcd/test/fixtures';
function ctx(reply,ran){return {root:fixtures+'/empty',ubus:ubus_stub({'service.list':reply}),spawn:a=>{push(ran??[],a);return 0;}};}
test('status follows procd, including stopped and absent instances',()=>{
	eq(status(ctx(json(readfile(fixtures+'/service-list.json')))).running,true);
	eq(status(ctx({})).running,false);
	eq(status(ctx({adguardhome:{instances:{one:{running:false}}}})).running,false);
});
test('service is a static allowlist of init actions',()=>{
	let ran=[];let c=ctx({},ran);
	for(let a in ['start','stop','restart','enable','disable'])service(c,a);
	eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'adguardhome','/etc/init.d/adguardhome',a]));
	for(let a in [null,{},1,'restart; reboot','constructor','reload'])eq(service(c,a),2);
	eq(length(ran),5);
});
done();
