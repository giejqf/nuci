// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {fields} from 'nuci.app.dawn-fields';
import {field_ok,config_valid,reports,status,service} from 'nuci.app.dawn';
let data={dawn:{network:{'.type':'network',tcp_ip:'127.0.0.1',tcp_port:'18126',network_option:'3'},global:{'.type':'metric',duration:'150',rrm_mode:'pat'}}};
let spawned=[],bus=ubus_stub({'service.list':{dawn:{instances:{main:{running:true,command:['private-key']}}}},'dawn.get_network':{},'dawn.get_hearing_map':{}}),ctx={root:'/tmp/nuci-dawn-absent',uci:uci_stub(data),ubus:bus,spawn:a=>{push(spawned,a);return 0;}};
function field(k){for(let f in fields)if(f.key==k)return f;return null;}
test('all native field types enforce their bounds and reject command/control input',()=>{
 eq(config_valid(ctx),true);
 for(let pair in [['tcp_ip','127.0.0.1'],['shared_key','1234567890123456'],['steering_ssid',['Guest Wi-Fi','中文网络']],['neighbors','02:11:22:33:44:55 02:11:22:33:44:66'],['rssi_val','-60'],['rrm_mode','PAT'],['duration','0'],['update_beacon_reports','0']])eq(field_ok(field(pair[0]),pair[1]),true);
 for(let pair in [['tcp_ip','999.1.1.1'],['shared_key','short'],['shared_key','123456789012345\n'],['steering_ssid',['x\u0000y']],['neighbors','bad'],['hostapd_dir','/var/run/../shadow'],['tcp_port','65536'],['update_client','0'],['rrm_mode','pp'],['kicking','4'],['rssi_val','-121']])eq(field_ok(field(pair[0]),pair[1]),false);
});
test('the 6 GHz band and the kick request limits are checked like the other options',()=>{
 for(let pair in [['remove_kick_request','0'],['remove_kick_request','3600'],['max_kick_requests','0'],['max_kick_requests','3']])eq(field_ok(field(pair[0]),pair[1]),true,pair[0]);
 for(let pair in [['remove_kick_request','-1'],['remove_kick_request','1d'],['max_kick_requests','-3']])eq(field_ok(field(pair[0]),pair[1]),false,pair[0]);
 data.dawn['802_11ax']={'.type':'metric',initial_score:'110'};eq(config_valid(ctx),true);data.dawn['802_11ax'].initial_score='bad';eq(config_valid(ctx),false);delete data.dawn['802_11ax'];eq(config_valid(ctx),true);
});
test('a second line never passes a check',()=>{
 for(let pair in [['tcp_ip','127.0.0.1\nx'],['tcp_port','1026\n1'],['neighbors','02:11:22:33:44:55\nbad'],['hostapd_dir','/var/run/hostapd\n/etc'],['hostapd_dir','/etc\n/var/run/hostapd'],['rrm_mode','pat\nx'],['duration','0\n']])eq(field_ok(field(pair[0]),pair[1]),false,pair[0]);
 eq(service(ctx,'start\nreboot'),2);eq(length(spawned),0);
});
let b='02:11:22:33:44:55',m='02:AA:BB:CC:DD:EE';
test('native reports flatten APs, clients and probes and decode signed u32 signals/scores',()=>{
 let r=reports({'Lab':{[b]:{hostname:'peer',iface:'wlan0',freq:5180,[m]:{signal:4294967239,'rrm-caps':'.TAP....'},secret:'hidden'}}},{'Lab':{[m]:{[b]:{signal:4294967239,score:4294967281,freq:5180}}}});
 eq(length(r.aps),1);eq(r.clients[0].signal,-57);eq(r.clients[0].address,lc(m));eq(r.probes[0].score,-15);eq(index(sprintf('%J',r),'secret'),-1);eq(reports(null,null),{aps:[],clients:[],probes:[],truncated:false});
});
test('AP and probe report output is bounded',()=>{
 let entries={};for(let i=0;i<257;i++)entries[sprintf('02:11:22:33:%02x:%02x',int(i/256),i%256)]={hostname:'peer'};
 let r=reports({Lab:entries},{});eq(length(r.aps),256);eq(r.truncated,true);
});
test('status is restricted to reports, service flags and job metadata',()=>{let s=status(ctx);eq(s.running,true);eq(s.boot,false);eq(s.config_valid,true);eq(index(sprintf('%J',s),'private-key'),-1);eq(s.job.log,null);eq(bus.calls[1],['dawn','get_network',{}]);});
test('actions run fixed native argv and reject invalid configurations before start/reload',()=>{for(let a in ['start','stop','restart','reload','enable','disable'])service(ctx,a);eq(spawned[0],[RUNNER,'dawn','/etc/init.d/dawn','start']);eq(service(ctx,'restart;reboot'),2);data.dawn.network.tcp_port='bad';eq(service(ctx,'restart'),2);eq(service(ctx,'reload'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'dawn','/etc/init.d/dawn','stop']);});
test('unknown native options are preserved and do not disable valid services',()=>{data.dawn.network.tcp_port='18126';data.dawn.network.collision_domain='-1';data.dawn.network.bandwidth='-1';eq(config_valid(ctx),true);});
done();
