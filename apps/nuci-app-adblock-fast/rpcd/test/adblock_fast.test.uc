// SPDX-License-Identifier: Apache-2.0
'use strict';
import { readfile } from 'fs';
import { test, eq, here, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, service, check } from 'nuci.app.adblock_fast';
import { RUNNER } from 'nuci.job';
const fixtures = here() + '/../../apps/nuci-app-adblock-fast/rpcd/test/fixtures';
function ctx(reply, spawned) {
	return { root: fixtures + '/empty', ubus: ubus_stub({'service.list':reply}), spawn: argv => { push(spawned ?? [], argv); return 0; } };
}
test('status reads bounded procd data and handles missing service', () => {
	let s = status(ctx(json(readfile(fixtures + '/service-list.json'))));
	eq(s.state, 'statusSuccess');
	eq(s.entries, 1);
	eq(s.backend, 'dnsmasq.servers');
	eq(s.errors, []);
	eq(s.warnings[0].code, 'warningMissingRecommendedPackages');
	eq(status(ctx({'adblock-fast':{data:{errors:'bad',warnings:[false, {code:[]} ]}}})).warnings,[{code:'',info:''}]);
	eq(status(ctx({})).state, null);
	eq(status(ctx({'adblock-fast':{data:{status:[],message:{},entries:'10'}}})).entries,null);
});
test('service accepts only static actions and bounded pause time', () => {
	let ran=[]; let c=ctx({},ran);
	service(c,'reload'); service(c,'pause',60);
	eq(ran,[[RUNNER,'adblock-fast','/etc/init.d/adblock-fast','dl'],[RUNNER,'adblock-fast','/etc/init.d/adblock-fast','pause','60']]);
	for(let a in [null,{},'reboot','start;reboot','start\n','constructor']) eq(service(c,a),2);
	for(let v in [null,'60',0,601]) eq(service(c,'pause',v),2);
	eq(length(ran),2);
});
test('check validates DNS labels before spawning the job', () => {
	let ran=[]; let c=ctx({},ran);
	check(c,'ads.example.org');
	eq(ran,[[RUNNER,'adblock-fast-check','/etc/init.d/adblock-fast','check','ads.example.org']]);
	for(let d in ['',null,{},'-o','bad..org','bad_name.org','ads;reboot.org','a\n.org','ads.org\n','ads.org\n-x','-a.org','a-.org']) eq(check(c,d),2);
	eq(length(ran),1);
});
done();
