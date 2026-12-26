// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,unlink,rmdir,symlink,lsdir,lstat} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {name_ok,address_ok,config_valid,parse_status,parse_history,status,service,history} from 'nuci.app.apinger';
const root=mkdtemp('/tmp/nuci-apinger-XXXXXX');
for(let d in ['etc','etc/rc.d','usr','usr/bin','var','var/run','apinger','apinger/rrd'])mkdir(root+'/'+d,448);
const data={apinger:{wan:{'.type':'interface',status_interval:'1'},example:{'.type':'target',interface:'wan',address:'10.0.2.2',rrd:'1',alarm_down:'custom'},custom:{'.type':'alarm_down',time:'3'}},network:{wan:{'.type':'interface'},lan:{'.type':'interface'}}};
function ctx(ran,commands){return {root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{apinger:{instances:{wan:{running:true}}}}}),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(commands??[],a);return a[1]=='last'?'1794369266\n':'timestamp    loss              delay\n1794369300:  0.000e+00  5.500e-01\n';}};}
function rep(c,n){let s='';for(let i=0;i<n;i++)s+=c;return s;}
test('names are accepted up to 32 characters',()=>{eq(name_ok(rep('a',32)),true);eq(name_ok(rep('a',33)),false);eq(name_ok(''),false);});
test('IP literals and safe names reject configuration and path injection',()=>{
 for(let v in ['10.0.2.2','127.0.0.1','::1','2001:db8::1','2001:db8:1:2:3:4:5:6','::ffff:192.0.2.1'])eq(address_ok(v),true);
 for(let v in ['',null,'example.net','10.0.2.2/24','256.1.1.1','1.2.3','::::','1::2::3',':1:2:3:4:5:6:7','1:2:3:4:5:6:7:8:9','fe80::1%eth0','"; reboot','10.0.2.2\nuser "x"','::1\nx'])eq(address_ok(v),false);
 eq(name_ok('wan_6'),true);for(let n in ['../wan','bad-name','12wan','a;reboot','wan\nx'])eq(name_ok(n),false);
});
test('preflight validates all alarm thresholds, sample bounds and references',()=>{
 eq(config_valid(ctx()),true);
 data.apinger.example.address='::::';eq(config_valid(ctx()),false);data.apinger.example.address='10.0.2.2';
 data.apinger.example.interface='missing';eq(config_valid(ctx()),false);data.apinger.example.interface='wan';
 data.apinger.example.alarm_down='missing';eq(config_valid(ctx()),false);data.apinger.example.alarm_down='custom';
 data.apinger.example.avg_delay_samples='0';eq(config_valid(ctx()),false);delete data.apinger.example.avg_delay_samples;
 data.apinger.d={'.type':'alarm_delay',delay_low:'20',delay_high:'10'};eq(config_valid(ctx()),false);data.apinger.d.delay_high='30';eq(config_valid(ctx()),true);delete data.apinger.d;
 data.apinger.l={'.type':'alarm_loss',percent_low:'50',percent_high:'101'};eq(config_valid(ctx()),false);data.apinger.l.percent_high='90';eq(config_valid(ctx()),true);delete data.apinger.l;
 data.apinger.custom.time='0';eq(config_valid(ctx()),false);data.apinger.custom.time='3';
});
const line='10.0.2.2|10.0.2.15|example|6|4|1794369265|0.724ms||none\n';
test('actual daemon status includes units, empty warm-up loss and alarm names',()=>{
 eq(parse_status(line+line+'malformed\n','wan'),[{instance:'wan',target:'example',address:'10.0.2.2',source:'10.0.2.15',sent:6,received:4,timestamp:1794369265,latency:0.724,loss:null,alarms:[]}]);
 let p=parse_status(replace(replace(line,'0.724ms','25.000ms'),'||none','|20.000%|custom,delay'),'wan')[0];eq(p.loss,20.0);eq(p.alarms,['custom','delay']);
});
test('status joins configured instances with procd and bounds reports without following links',()=>{
 writefile(root+'/var/run/apinger-wan.status',line);writefile(root+'/usr/bin/rrdtool','');
 let st=status(ctx());eq(st.instances,[{name:'wan',running:true,report_exists:true,truncated:false}]);eq(length(st.targets),1);eq(st.interfaces,['lan','wan']);eq(st.enabled,false);eq(st.rrdtool,true);
 writefile(root+'/etc/rc.d/S80apinger','');eq(status(ctx()).enabled,true);unlink(root+'/etc/rc.d/S80apinger');
 unlink(root+'/var/run/apinger-wan.status');symlink('/etc/passwd',root+'/var/run/apinger-wan.status');eq(length(status(ctx()).targets),0);unlink(root+'/var/run/apinger-wan.status');
});
test('targets whose interface address apinger refuses are reported',()=>{
 eq(status(ctx()).unusable,[]);
 data.network.wan.ipaddr='192.0.2.1';eq(status(ctx()).unusable,[]);
 data.network.wan.ip6addr='2001:db8::1/64';eq(status(ctx()).unusable,[]);
 data.network.wan.ipaddr=['192.0.2.1/24'];eq(status(ctx()).unusable,[{target:'example',interface:'wan',address:'192.0.2.1/24'}]);
 delete data.network.wan.ipaddr;delete data.network.wan.ip6addr;
});
test('service jobs use a fixed program and allowlisted action; invalid config cannot restart',()=>{
 let ran=[];for(let a in ['start','stop','restart','enable','disable'])service(ctx(ran),a);
 eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'apinger','/etc/init.d/apinger',a]));
 for(let a in [null,{},'restart;reboot','constructor'])eq(service(ctx(ran),a),2);
 data.apinger.example.address='bad';eq(service(ctx(ran),'restart'),2);data.apinger.example.address='10.0.2.2';eq(length(ran),5);
});
test('native RRD header, exponent values and missing samples decode in column order',()=>{
 eq(parse_history('timestamp loss delay\n1794369300: nan 1.234e+00\n1794369600: 5e+01 -nan\n'),{rows:[{time:1794369300,loss:null,delay:1234.0},{time:1794369600,loss:50.0,delay:null}],truncated:false});
 eq(parse_history('loss delay\n1794369300: 1e+02 0e+00\n1794369600: 0e+00 5.9543533e-03\n').rows,[{time:1794369300,loss:100.0,delay:null},{time:1794369600,loss:0.0,delay:5.954}]);eq(parse_history('delay loss\n1794369300: 2e+00 1e+01\n').rows,[{time:1794369300,loss:10.0,delay:2000.0}]);
});
test('history only reads configured RRD targets, fixed files and allowed time windows',()=>{
 let commands=[];let c=ctx(null,commands);eq(history(c,'example',3600),4);
 writefile(root+'/apinger/rrd/apinger-target-example.rrd','fixture');let h=history(c,'example',3600);eq(h.rows,[{time:1794369300,loss:0.0,delay:550.0}]);eq(h.updated,1794369266);
 eq(commands,[['/usr/bin/rrdtool','fetch','/apinger/rrd/apinger-target-example.rrd','AVERAGE','--start','now-3600','--end','now','--resolution','12'],['/usr/bin/rrdtool','last','/apinger/rrd/apinger-target-example.rrd']]);
 for(let args in [['../shadow',3600],['example',1],['example','3600']])eq(history(c,args[0],args[1]),2);
 eq(history(c,'unknown',3600),4);data.apinger.example.rrd='0';eq(history(c,'example',3600),4);data.apinger.example.rrd='1';
 unlink(root+'/apinger/rrd/apinger-target-example.rrd');symlink('/etc/passwd',root+'/apinger/rrd/apinger-target-example.rrd');eq(history(c,'example',3600),4);
});
function clean(p){if(lstat(p)?.type=='directory'){for(let n in lsdir(p)??[])clean(p+'/'+n);rmdir(p);}else unlink(p);}
clean(root);done();
