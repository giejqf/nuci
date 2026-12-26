// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,readfile,writefile,unlink,rmdir,lsdir,lstat,symlink} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {name_ok,host_ok,config_valid,parse_tracking,parse_sources,parse_stats,status,service,report} from 'nuci.app.chrony';
const FIX=getenv('NUCI_TEST_DIR')+'/../../apps/nuci-app-chrony/rpcd/test/fixtures';
const root=mkdtemp('/tmp/nuci-chrony-test-XXXXXX');for(let p in ['var','var/etc','var/etc/chrony.d'])mkdir(root+'/'+p,448);
const data={network:{lan:{'.type':'interface'},wan6:{'.type':'interface'},'bad name':{'.type':'interface'}},chrony:{local:{'.type':'server',hostname:'127.0.0.1',port:'43123',iburst:'1'},step:{'.type':'makestep',threshold:'1',limit:'3'}}};
const svc={chronyd:{instances:{daemon:{running:true,command:['/usr/sbin/chronyd','-n']}}}};
function fixture(name){return readfile(FIX+'/'+name+'.csv');}
function ctx(ran){return {root,uci:uci_stub(data),ubus:ubus_stub({'service.list':svc}),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(ran??[],a);if(a[0]=='/usr/sbin/chronyd')return 'chronyd version 4.8 (-NTS +IPV6)';if(a[0]=='/sbin/logread')return 'chronyd: test\n';return fixture(a[length(a)-1]);}};}
test('source grammar, native bounds and NTS capability are checked before starting',()=>{
 for(let v in ['pool.ntp.org','ntp.example.','2001:db8::1','127.0.0.1'])eq(host_ok(v),true);
 for(let v in ['bad server','ntp;reboot','999.0.0.1','a..b','foo.-bar','::ffff:127.0.0.1','ntp.example\nallow 0/0','127.0.0.1\nx','::1\nx'])eq(host_ok(v),false);
 eq(name_ok('pool_1'),true);eq(name_ok('../pool'),false);eq(name_ok('pool\nx'),false);eq(config_valid(ctx(),false),true);
 for(let bad in ['65536','123\nallow']){data.chrony.local.port=bad;eq(config_valid(ctx(),false),false);}data.chrony.local.port='43123';
 data.chrony.local.nts='1';eq(config_valid(ctx(),false),false);eq(config_valid(ctx(),true),true);delete data.chrony.local.nts;data.chrony.badpeer={'.type':'peer',hostname:'ntp.example',nts:'1'};eq(config_valid(ctx(),true),false);delete data.chrony.badpeer;
 data.chrony.local.minpoll='12';data.chrony.local.maxpoll='6';eq(config_valid(ctx(),false),false);delete data.chrony.local.minpoll;delete data.chrony.local.maxpoll;
 delete data.chrony.step.limit;eq(config_valid(ctx(),false),false);data.chrony.step.limit='3';
});
test('actual tracking CSV retains timestamps and signed corrections in seconds',()=>{
 let t=parse_tracking(fixture('tracking'));eq(t.reference,'7F000001');eq(t.address,'127.0.0.1');eq(t.stratum,9);eq(t.leap,'Normal');eq(t.last_offset,0.000004170);eq(t.system_offset,-0.000003062);eq(parse_tracking('506 Cannot talk to daemon'),null);
});
test('actual source and statistics CSV preserves selection and octal reach',()=>{
 let s=parse_sources(fixture('sources')).rows[0];eq(s.state,'*');eq(s.reach,'377');eq(s.stratum,8);eq(s.offset,0.000018525);
 let t=parse_stats(fixture('sourcestats')).rows[0];eq(t.samples,13);eq(t.span,11);eq(t.offset,0.000000092);
 let many='';for(let i=0;i<300;i++)many+=fixture('sources');eq(length(parse_sources(many).rows),256);eq(parse_sources(many).truncated,true);eq(parse_sources('200 OK\n').rows,[]);
});
test('status queries only the local socket with bounded retries and distinguishes the hotplug helper',()=>{
 let ran=[],s=status(ctx(ran));eq(s.running,true);eq(s.nts,false);eq(s.config_valid,true);eq(s.networks,['lan','wan6']);eq(s.sources[0].state,'*');eq(s.activity,[1,0,0,0,0]);
 eq(ran[1],['/usr/bin/chronyc','-c','-h','/var/run/chrony/chronyd.sock','-m','timeout 100','retries 0','tracking']);
 let stopped={...ctx(),ubus:ubus_stub({'service.list':{chronyd:{instances:{hotplug:{running:true,command:['/usr/sbin/chrony-hotplug']}}}}})};eq(status(stopped).running,false);eq(status(stopped).tracking,null);eq(status(stopped).sources,[]);
});
test('fixed jobs reject invalid actions and an active competing NTP daemon',()=>{
 let ran=[];for(let a in ['start','stop','restart','enable','disable','stop-sysntpd'])service(ctx(ran),a);
 let jobs=filter(ran,a=>a[0]==RUNNER);eq(jobs[0],[RUNNER,'chrony','/etc/init.d/chronyd','start']);eq(jobs[5],[RUNNER,'chrony','/etc/init.d/sysntpd','stop']);
 for(let a in ['restart;reboot','restart\nx','constructor',null])eq(service(ctx(ran),a),2);
 let conflict={...ctx(ran),ubus:ubus_stub({'service.list':{sysntpd:{instances:{ntp:{running:true}}}}})};eq(service(conflict,'start'),2);eq(status(conflict).sysntpd_running,true);
});
test('generated-config and log reports use fixed bounded paths and reject symlinks',()=>{
 let p=root+'/var/etc/chrony.d/10-uci.conf';writefile(p,'server 127.0.0.1 port 43123\n');eq(report(ctx(),'config').text,'server 127.0.0.1 port 43123\n');
 let big='';for(let i=0;i<40000;i++)big+='a';writefile(p,big);eq(report(ctx(),'config').truncated,true);unlink(p);symlink('/etc/passwd',p);eq(report(ctx(),'config').text,'');eq(report(ctx(),'log').text,'chronyd: test\n');eq(report(ctx(),'../config'),2);
});
function clean(p){if(lstat(p)?.type=='directory'){for(let n in lsdir(p)??[])clean(p+'/'+n);rmdir(p);}else unlink(p);}
clean(root);done();
