// SPDX-License-Identifier: Apache-2.0
'use strict';
import {readfile} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {device_ok,network,config_valid,parse_rules,status,service} from 'nuci.app.bcp38';
const FIX=getenv('NUCI_TEST_DIR')+'/../../apps/nuci-app-bcp38/rpcd/test/fixtures';
const data={bcp38:{config:{'.type':'bcp38',enabled:'1',interface:'nucibcp0',detect_upstream:'0',match:['198.51.100.0/24'],nomatch:['198.51.100.2/32']}}};
let fixture=readfile(FIX+'/runtime.json');
function ctx(ran){return {root:'/nonexistent',uci:uci_stub(data),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(ran??[],a);return fixture;}};}
test('IPv4 prefixes normalize host bits and reject IPv6, grammar injection and invalid bounds',()=>{
 eq(network('198.51.100.2/24'),{first:3325256704,last:3325256959,canonical:'198.51.100.0/24'});
 eq(network('0.0.0.0/0'),{first:0,last:4294967295,canonical:'0.0.0.0/0'});
 eq(network('255.255.255.255').canonical,'255.255.255.255/32');
 for(let v in ['',null,'256.1.1.1','192.0.2.1/33','2001:db8::/64','192.0.2.0/24\nflush ruleset','192.000.2.1'])eq(network(v),null);
 eq(device_ok('eth0.2'),true);for(let v in ['eth0;reboot','a b','abcdefghijklmnop','../eth0'])eq(device_ok(v),false);
});
test('preflight checks the first native section, scalar/list prefixes and overlapping intervals',()=>{
 eq(config_valid(ctx()),true);data.bcp38.config.match='192.0.2.0/24';eq(config_valid(ctx()),true);
 data.bcp38.config.match=['10.0.0.0/8','10.2.0.0/16'];eq(config_valid(ctx()),false);data.bcp38.config.match=['198.51.100.0/24'];
 data.bcp38.config.interface='eth0\nadd rule';eq(config_valid(ctx()),false);data.bcp38.config.interface='nucibcp0';
 data.bcp38.config.priority='-2147483648';eq(config_valid(ctx()),true);data.bcp38.config.priority='2147483648';eq(config_valid(ctx()),false);delete data.bcp38.config.priority;
 data.bcp38.config.detect_upstream='yes';eq(config_valid(ctx()),false);data.bcp38.config.detect_upstream='0';
});
test('actual nft JSON decodes hooks, devices, CIDR sets and plain-address exceptions',()=>{
 let r=parse_rules(json(fixture));eq(r.active,true);eq(r.devices,['nucibcp0']);eq(r.priority,2);eq(r.nomatch,['198.51.100.2/32']);eq(length(r.match),9);
 let raw=json(fixture);for(let row in raw.nftables)for(let expr in row.rule?.expr??[])if(expr.counter){expr.counter.packets=17;expr.counter.bytes=1400;}
 r=parse_rules(raw);eq(r.counters.outgoing,{packets:17,bytes:1400});eq(r.counters.incoming,{packets:17,bytes:1400});eq(r.counters.dhcp,{packets:17,bytes:1400});
 let auto=parse_rules(json(readfile(FIX+'/auto.json')));eq(auto.nomatch,['198.51.100.0/24']);
});
test('missing or oversized runtime output stays bounded and never invents an active filter',()=>{
 eq(parse_rules(null).active,false);eq(parse_rules({nftables:[]}).match,[]);
 let elems=[];for(let i=0;i<300;i++)push(elems,'192.0.2.1');let r=parse_rules({nftables:[{set:{table:'bcp38',name:'bcp38-match',elem:elems}}]});eq(length(r.match),256);eq(r.truncated,true);
 let st=status(ctx());eq(st.active,true);eq(st.configured,true);eq(st.boot,false);eq(st.config_valid,true);eq(st.sections,1);
 eq(status({...ctx(),run:()=>''}).active,false);
 let long='x';while(length(long)<=262144)long+=long;st=status({...ctx(),run:()=>long});eq(st.active,true);eq(st.truncated,true);
});
test('service actions use fixed native commands and invalid settings cannot rebuild rules',()=>{
 let ran=[];for(let a in ['reload','stop','enable','disable'])service(ctx(ran),a);
 eq(ran,[[RUNNER,'bcp38','/usr/lib/bcp38/run.sh'],[RUNNER,'bcp38','/usr/lib/bcp38/run.sh','stop'],[RUNNER,'bcp38','/bin/sh','-c','/etc/init.d/bcp38 enable && exec /etc/init.d/bcp38 start'],[RUNNER,'bcp38','/etc/init.d/bcp38','disable']]);
 for(let a in ['restart;reboot','constructor','stop\nreload','stop\n',null])eq(service(ctx(ran),a),2);
 data.bcp38.config.interface='bad device';eq(service(ctx(ran),'reload'),2);data.bcp38.config.interface='nucibcp0';eq(length(ran),4);
});
done();
