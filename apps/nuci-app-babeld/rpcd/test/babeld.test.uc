// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {schema} from 'nuci.app.babeld_schema';
import {name_ok,device_ok,ip_ok,prefix_ok,id_ok,action_ok,field_ok,config_valid,flatten,status,service,report} from 'nuci.app.babeld';
const data={babeld:{general:{'.type':'general',ubus_bindings:'true',export_table:'241',import_table:['254']},link:{'.type':'interface',ifname:'nucibabel0',type:'wired',hello_interval:'0.5'},rule:{'.type':'filter',type:'in',ip:'198.18.113.1/32',action:'deny'}},network:{lan:{'.type':'interface'},wan:{'.type':'interface'}}};
function ctx(ran,replies){return {root:'/nonexistent',uci:uci_stub(data),ubus:ubus_stub(replies??{'service.list':{babeld:{instances:{instance1:{running:true}}}},'babeld.get_info':{babeld_version:'babeld-1.13.1-ubus-mod',my_id:'02:00:00:00:00:00:00:11',host:'OpenWrt'},'babeld.get_neighbours':{IPv6:[{address:'fe80::22',dev:'nucibabel0',hello_reach:65535,uhello_reach:0,rxcost:96,txcost:96,rtt:'0.000',if_up:true}]}}),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(ran??[],a);return 'daemon.err babeld: test\n';}};}
test('safe names, devices and literal addresses reject grammar injection',()=>{
 eq(name_ok('nuci_1'),true);eq(name_ok('bad-name'),false);eq(device_ok('br-lan.2'),true);eq(device_ok('lan\nredistribute allow'),false);
 for(let v in ['192.0.2.1','fe80::22','::1','::ffff:192.0.2.1'])eq(ip_ok(v),true);
 for(let v in ['',null,'256.0.0.1','1.2.3','::::','1::2::3',':1:2:3:4:5:6:7','fe80::22%eth0'])eq(ip_ok(v),false);
 eq(prefix_ok('198.18.113.1/32'),true);eq(prefix_ok('2001:db8::/64'),true);eq(prefix_ok('192.0.2.0/33'),false);
 eq(id_ok('02:00:00:00:00:00:00:22'),true);eq(id_ok('02:00:00:00:00:22'),true);eq(id_ok('02:00:00:00:22'),false);
});
test('filter actions accept compatible token pairs and reject other grammar',()=>{
 for(let a in ['allow','deny','metric 128'])eq(action_ok(a,'in'),true);
 eq(action_ok('src-prefix 2001:db8::/64 metric 128','redistribute'),true);
 eq(action_ok('table 200 pref-src 2001:db8::1','install'),true);
 for(let a in ['allow deny','metric -1','metric 65536','table 0','pref-src host','deny\ninterface eth0','metric 1 metric 2','table 200'])eq(action_ok(a,'in'),false);
});
test('schema validates every field kind and supports scalar native import table',()=>{
 for(let k in schema)for(let f in schema[k]){eq(field_ok(f,null,'in'),true);eq(field_ok(f,'\ninvalid','in'),false);}
 eq(field_ok(schema.general[0],'true','in'),true);eq(field_ok(schema.general[0],'1','in'),false);
 let f=filter(schema.general,f=>f.key=='import_table')[0];eq(field_ok(f,'254','in'),true);eq(field_ok(f,['254','100'],'in'),true);eq(field_ok(f,['0'],'in'),false);
});
test('text after a line break never passes a check',()=>{
 let good={enum:'true',uint:'1',number:'1',ip:'192.0.2.1',ipv6:'ff02::1',device:'br-lan',prefix:'192.0.2.0/24',id:'02:00:00:00:00:22',token:'k1',path:'/etc/b.conf',action:'allow',tables:'254'};
 for(let k in schema)for(let f in schema[k]){
  let v=(f.kind=='enum')?filter(f.choices,c=>length(c))[0]:good[f.kind];
  eq([f.key,field_ok(f,v,'in')],[f.key,true]);
  for(let bad in [v+'\nredistribute allow',v+'\n','x y\n'+v])eq([f.key,field_ok(f,bad,'in')],[f.key,false]);
 }
 eq(service(ctx(),'start\nreboot'),2);
});
test('preflight rejects false ignore emitted by native init, bad lengths and invalid RTT ordering',()=>{
 eq(config_valid(ctx()),true);data.babeld.general.export_table='16113';eq(config_valid(ctx()),false);data.babeld.general.export_table='241';data.babeld.link.ignore='false';eq(config_valid(ctx()),false);data.babeld.link.ignore='true';eq(config_valid(ctx()),true);data.babeld.link.ignore='1';eq(config_valid(ctx()),true);data.babeld.link.ignore='enabled';eq(config_valid(ctx()),true);delete data.babeld.link.ignore;
 data.babeld.rule.eq='33';eq(config_valid(ctx()),false);delete data.babeld.rule.eq;
 data.babeld.link.rtt_min='120';data.babeld.link.rtt_max='10';eq(config_valid(ctx()),false);delete data.babeld.link.rtt_min;delete data.babeld.link.rtt_max;
 data.babeld.general.daemonise='true';eq(config_valid(ctx()),false);delete data.babeld.general.daemonise;
});
test('target neighbor schema is normalized and native route flags are preserved',()=>{
 let st=status(ctx());eq(st.running,true);eq(st.available,true);eq(st.config_valid,true);eq(st.interfaces,['lan','wan']);eq(st.neighbours,[{family:'IPv6',address:'fe80::22',device:'nucibabel0',hello_reach:65535,uhello_reach:0,rxcost:96,txcost:96,rtt:'0.000',up:true}]);
 let f=flatten({IPv4:[{address:'198.18.113.1/32',src_prefix:'0.0.0.0/0',route_metric:96,route_smoothed_metric:120,refmetric:0,id:'02:00:00:00:00:00:00:22',seqno:3,age:1,via:'fe80::22',nexthop:'198.18.112.2',installed:true,feasible:true}]},'routes');
 eq(f.rows[0].metric,96);eq(f.rows[0].installed,true);eq(f.rows[0].nexthop,'198.18.112.2');
 let rows=[];for(let i=0;i<300;i++)push(rows,{address:'2001:db8::/64'});eq(flatten({IPv6:rows},'xroutes').truncated,true);eq(length(flatten({IPv6:rows},'xroutes').rows),256);
});
test('stopped daemon is handled without calling missing native objects',()=>{
 let c=ctx(null,{'service.list':{}}),st=status(c);eq(st.running,false);eq(st.available,false);eq(st.routes,[]);eq(c.ubus.calls,[['service','list',{name:'babeld'}]]);
});
test('service and log methods use fixed programs and bounded reports',()=>{
 let ran=[];for(let a in ['start','stop','restart','enable','disable'])service(ctx(ran),a);
 eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'babeld','/etc/init.d/babeld',a]));
 eq(service(ctx(ran),'restart;reboot'),2);data.babeld.link.ignore='false';eq(service(ctx(ran),'restart'),2);delete data.babeld.link.ignore;eq(length(ran),5);
 eq(report(ctx(ran)),{text:'daemon.err babeld: test\n',truncated:false});eq(ran[5],['/sbin/logread','-e','babeld','-l','60']);
 eq(report({run:()=>join('',map([1,2,3,4,5,6,7,8,9],()=> 'xxxxxxxxxxxxxxxx'))}).truncated,false);
});
done();
