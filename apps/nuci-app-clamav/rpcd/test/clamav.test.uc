// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,readfile,writefile,symlink,unlink,rmdir,lsdir,lstat} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {path_ok,host_ok,field_ok,url_ok,config_valid,scan_path_ok,build_update,status,service,scan,update,report} from 'nuci.app.clamav';
const FIX=getenv('NUCI_TEST_DIR')+'/../../apps/nuci-app-clamav/rpcd/test/fixtures';
const root=mkdtemp('/tmp/nuci-clamav-test-XXXXXX');
for(let p in ['etc','etc/clamav','etc/rc.d','mnt','mnt/data','tmp','tmp/nuci-jobs','db'])mkdir(root+'/'+p,448);
writefile(root+'/mnt/data/clean.txt','clean');symlink('/etc/passwd',root+'/mnt/data/link');symlink(root+'/mnt/data',root+'/mnt/linked');
const data=json(readfile(FIX+'/defaults.json'));
const reply={'nuci-clamav':{instances:{scanner:{running:true,pid:123}}},'nuci-freshclam':{instances:{}},'clamav-milter':{instances:{mail:{running:true,pid:124}}}};
function ctx(ran){return {root,uci:uci_stub(data),ubus:ubus_stub({'service.list':reply}),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(ran??[],a);return 'ClamAV: test log\n';}};}
test('all target default sections are accepted, while invalid directives and limits are refused',()=>{
 for(let id in ['clamav','freshclam','clamav-milter'])eq(config_valid(ctx(),id),true);
 data.clamav.clamav.MaxThreads='0';eq(config_valid(ctx(),'clamav'),false);data.clamav.clamav.MaxThreads='10';
 data.clamav.clamav.clamd_config_file='/etc/shadow';eq(config_valid(ctx(),'clamav'),false);data.clamav.clamav.clamd_config_file='/etc/clamav/clamd.conf';
 for(let v in ['127.0.0.1\nVirusEvent bad','127.0.0.1\n']){data.clamav.clamav.TCPAddr=v;eq(config_valid(ctx(),'clamav'),false);}data.clamav.clamav.TCPAddr='127.0.0.1';
 data['clamav-milter'].clamav_milter.Foreground='false';eq(config_valid(ctx(),'clamav-milter'),false);data['clamav-milter'].clamav_milter.Foreground='true';
});
test('literal URLs, hosts and paths reject credentials, control characters and traversal',()=>{
 for(let v in ['file:///mnt/av/db.ndb','https://example.net/db.ndb','http://127.0.0.1:8081/db.hdb'])eq(url_ok(v),true);
 for(let v in ['https://user:secret@example.net/db','file:///tmp/../etc/passwd','https://example.net/db\nVirusEvent bad'])eq(url_ok(v),false);
 eq(path_ok('/tmp//nuci-jobs'),false);eq(path_ok('/tmp/a\n'),false);eq(host_ok('example.net\nx'),false);eq(host_ok('999.0.0.1'),false);
 let fill=(n)=>replace(sprintf('%'+n+'s',''),/ /gs,'a');
 eq(host_ok(fill(63)+'.net'),true);eq(host_ok(fill(64)+'.net'),false);eq(host_ok('a-.net'),false);
 for(let k in [['user',32],['database',64]]){eq(field_ok({kind:k[0]},fill(k[1])),true);eq(field_ok({kind:k[0]},fill(k[1]+1)),false);eq(field_ok({kind:k[0]},'-a'),false);}
eq(host_ok('2001:db8::1'),true);
});
test('scan paths must be regular files or directories, with no symlink component or job recursion',()=>{
 eq(scan_path_ok(ctx(),'/mnt/data/clean.txt'),true);eq(scan_path_ok(ctx(),'/mnt/data'),true);
 for(let p in ['/etc/passwd','/mnt/data/link','/mnt/linked/clean.txt','/tmp/nuci-jobs/result','/mnt/data/../data/clean.txt','/mnt/missing'])eq(scan_path_ok(ctx(),p),false);
});
test('status follows the actual adapters and bounds database metadata without reading contents',()=>{
 data.clamav.clamav.DatabaseDirectory='/db';writefile(root+'/db/test.ndb','signature');writefile(root+'/db/secret.key','not returned');symlink('/etc/passwd',root+'/db/link.ndb');writefile(root+'/etc/rc.d/S90nuci-clamav','enabled');
 let s=status(ctx());eq(s.services[0].running,true);eq(s.services[0].pid,123);eq(s.services[0].boot,true);eq(s.services[1].running,false);eq(length(s.databases.files),1);eq(s.databases.files[0].name,'test.ndb');eq(s.databases.files[0].size,9);
 for(let i=0;i<135;i++)writefile(root+'/db/a'+i+'.ndb','test');eq(length(status(ctx()).databases.files),128);eq(status(ctx()).databases.truncated,true);
});
test('fixed scanner commands distinguish detections from service jobs and refuse arbitrary actions',()=>{
 let ran=[];service(ctx(ran),'clamav','start');service(ctx(ran),'clamav','ping');service(ctx(ran),'clamav','reload-database');scan(ctx(ran),'/mnt/data/clean.txt');
 eq(ran[0],[RUNNER,'clamav-service','/etc/init.d/nuci-clamav','start']);eq(ran[1],[RUNNER,'clamav-service','/usr/sbin/clamdscan','-c','/tmp/clamav/clamd.conf','--ping=10:1']);eq(ran[3],[RUNNER,'clamav-scan','/usr/sbin/clamdscan','-c','/tmp/clamav/clamd.conf','--fdpass','--no-summary','--stdout','/mnt/data/clean.txt']);
 for(let a in ['restart;reboot','constructor',null,'start\n'])eq(service(ctx(ran),'clamav',a),2);eq(service(ctx(ran),'clamav\n','start'),2);eq(scan(ctx(ran),'/mnt/data/clean.txt\n'),2);eq(service(ctx(ran),'../clamav','start'),2);eq(service(ctx(ran),'freshclam','ping'),2);eq(scan(ctx(ran),'/etc/shadow'),2);eq(length(ran),4);
});
test('one-shot updates use validated native fields, custom scope and an independent fixed helper',()=>{
 let f=data.freshclam.freshclam;f.nuci_custom_only='yes';eq(build_update(ctx()),null);f.DatabaseCustomURL='file:///mnt/av/custom.ndb';
 let built=build_update(ctx());eq(built.custom,true);eq(index(built.text,'DatabaseCustomURL file:///mnt/av/custom.ndb\n')>=0,true);eq(index(built.text,'nuci_custom_only'),-1);eq(index(built.text,'freshclam_config_file'),-1);
 let ran=[];update(ctx(ran));eq(ran[0],[RUNNER,'clamav-update','/usr/libexec/nuci/clamav-update']);
 reply['nuci-freshclam'].instances.daemon={running:true};eq(update(ctx(ran)),2);delete reply['nuci-freshclam'].instances.daemon;
});
test('generated configuration reports are bounded and refuse leaf symlinks or arbitrary selectors',()=>{
 let p=root+'/etc/clamav/clamd.conf';writefile(p,'LocalSocket /tmp/clamd.sock\n');eq(report(ctx(),'clamav','config').text,'LocalSocket /tmp/clamd.sock\n');
 let big='';for(let i=0;i<40000;i++)big+='a';writefile(p,big);eq(report(ctx(),'clamav','config').truncated,true);unlink(p);symlink('/etc/passwd',p);eq(report(ctx(),'clamav','config').text,'');
 let ran=[];eq(report(ctx(ran),'freshclam','log').text,'ClamAV: test log\n');eq(ran[0],['/sbin/logread','-e','freshclam','-l','60']);eq(report(ctx(),'clamav','../config'),2);eq(report(ctx(),'clamav','log\n'),2);
});
function clean(p){if(lstat(p)?.type=='directory'){for(let n in lsdir(p)??[])clean(p+'/'+n);rmdir(p);}else unlink(p);}
clean(root);done();
