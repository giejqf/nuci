// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {path_ok,field_ok,config_valid,status,service} from 'nuci.app.cloudflared';
let data={cloudflared:{config:{'.type':'cloudflared',enabled:'0',interfaces:['wan'],protocol:'auto',loglevel:'info'}}};
let spawned=[];
let ctx={root:'/tmp/nuci-cloudflared-absent',uci:uci_stub(data),ubus:ubus_stub({'service.list':{cloudflared:{instances:{config:{running:true,command:['secret-token']}}}}}),spawn:a=>{push(spawned,a);return 0;}};
test('native configuration validates lists, durations, IPs and local metrics listeners',()=>{eq(config_valid(ctx),true);for(let pair in [['interfaces',['wan','wan6']],['edge_bind_address','2001:db8::1'],['edge_bind_address','127.0.0.1'],['metrics','[::1]:20241'],['grace_period','1m30s'],['tag','site=router']])eq(field_ok(pair[0],pair[1]),true);for(let pair in [['metrics','0.0.0.0:20241'],['metrics','127.0.0.1:65536'],['edge_bind_address','999.1.1.1'],['edge_bind_address',':::'],['token','abc; reboot'],['interfaces','wan; reboot'],['protocol','udp'],['grace_period','1s;reboot'],['retries','101'],['loglevel','trace']])eq(field_ok(pair[0],pair[1]),false);});
test('paths reject traversal and control characters',()=>{eq(path_ok('/etc/cloudflared/config.yml'),true);eq(path_ok('/etc/cloudflared/../shadow'),false);eq(field_ok('token','abc\nxyz'),false);for(let k in ['interfaces','metrics','grace_period','tag','retries','logfile','edge_bind_address'])eq(field_ok(k,{interfaces:'wan',metrics:'127.0.0.1:80',grace_period:'1s',tag:'a=b',retries:'5',logfile:'/tmp/a.log',edge_bind_address:'127.0.0.1'}[k]+'\n'),false);eq(path_ok('/tmp/a\n/etc/shadow'),false);eq(field_ok('logfile','/root/secret'),false);eq(field_ok('logfile','/root/.cloudflared/x.log'),false);eq(field_ok('origincert','/root/.cloudflared/cert.pem'),true);eq(field_ok('config','/root/.cloudflared/../secret'),false);eq(field_ok('config','/root/secret'),false);});
test('interface names keep their length limit',()=>{let x=n=>{let s='';while(length(s)<n)s+='x';return s;};eq([field_ok('interfaces',[x(32)]),field_ok('interfaces',[x(33)])],[true,false]);});
test('status never exposes procd commands, tokens, files or job output',()=>{let s=status(ctx);eq(s.running,true);eq(s.boot,false);eq(s.enabled,false);eq(s.config_valid,true);eq(index(sprintf('%J',s),'secret-token'),-1);eq(s.job.log,null);});
test('service jobs use fixed argv and validate before launch',()=>{for(let a in ['start','stop','restart','enable','disable'])service(ctx,a);eq(spawned[0],[RUNNER,'cloudflared','/etc/init.d/cloudflared','start']);for(let a in ['reload','constructor','start;reboot','start\n',null])eq(service(ctx,a),2);data.cloudflared.config.protocol='bad';eq(service(ctx,'start'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'cloudflared','/etc/init.d/cloudflared','stop']);});
done();
