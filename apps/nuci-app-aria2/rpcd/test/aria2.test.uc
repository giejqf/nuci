// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,lstat,lsdir,unlink,rmdir,symlink} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {FIELDS} from 'nuci.app.aria2_schema';
import {config_path,name_ok,value_ok,config_valid,status,service,report,redact_file,redact_log} from 'nuci.app.aria2';
const root=mkdtemp('/tmp/nuci-aria2-XXXXXX');
for(let d in ['etc','etc/rc.d','var','var/etc','var/etc/aria2','var/log','tmp','tmp/downloads','tmp/nuci-jobs','tmp/nuci-jobs/aria2'])mkdir(root+'/'+d,448);
const data={aria2:{main:{'.type':'aria2',enabled:'1',user:'aria2',dir:'/tmp/downloads',config_dir:'/var/etc/aria2',rpc_auth_method:'token',rpc_secret:'test-secret',enable_dht:'false',extra_settings:['enable-dht=false'],log:'/var/log/aria2-test.log'}}};
function ctx(ran,commands){return {root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{aria2:{instances:{'aria2.main':{running:true}}}}}),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(commands??[],a);return 'RPC token:test-secret at http://example.net/file?secret=abc\n';}};}
function field(key){for(let f in FIELDS)if(f.key==key)return f;return null;}
test('standalone option validators reject newlines, invalid ranges, paths and list syntax',()=>{
 eq(name_ok('main_2'),true);for(let s in ['../main','a;reboot','1bad'])eq(name_ok(s),false);
 for(let pair in [['rpc_listen_port','6800'],['max_connection_per_server','16'],['min_split_size','20M'],['listen_port','6881-6999,7100'],['seed_ratio','1.5'],['header',['Authorization: Bearer fixture']],['extra_settings',['rpc-listen-all=false']]])eq(value_ok(field(pair[0]),pair[1]),true);
 for(let pair in [['rpc_listen_port','80'],['max_connection_per_server','17'],['listen_port','99999'],['listen_port','9-1'],['seed_ratio','-1'],['dir','/tmp/../etc'],['config_dir','/'],['config_dir','/etc/config'],['log','/etc/shadow'],['user','bad;root'],['user_agent','agent\nsecret=value'],['header',['bad header']],['extra_settings',['not an option']],['bt_tracker',['file:///etc/shadow']]])eq(value_ok(field(pair[0]),pair[1]),false);
});
test('no option accepts a line break around or inside a valid value',()=>{
 let valid={enum:'true',path:'/tmp/downloads',integer:'6800',decimal:'1.5',size:'20M',ports:'6881-6999',text:'aria2'};
 let entries={header:'Name: value',extra_settings:'rpc-listen-all=false',bt_tracker:'http://192.0.2.1/announce'};
 for(let f in FIELDS){
  let good=f.kind=='list'?entries[f.key]:f.kind=='enum'?f.choices[0]:f.key=='log'?'/var/log/aria2.log':f.key=='config_dir'?'/var/etc/aria2':valid[f.kind];
  let given=v=>f.kind=='list'?[v]:v;
  for(let bad in [good+'\n','\n'+good,good+'\nenable-rpc=false'])eq([f.key,value_ok(f,given(bad))],[f.key,false]);
 }
 for(let f in FIELDS)if(f.kind=='text')eq(value_ok(f,'-e x\\nenable-rpc=false'),false);
 for(let bad in ['main\n','\nmain','main\nx'])eq(name_ok(bad),false);
 for(let bad in ['start\n','\nstart'])eq(service(ctx(),bad),2);
 for(let bad in ['config\n','log\nconfig'])eq(report(ctx(),'main',bad),2);
 eq(report(ctx(),'main\n','config'),2);
});
test('service preflight requires directories, usable auth, TLS inputs and unique ports',()=>{
 eq(config_valid(ctx()),true);data.aria2.main.dir='/missing';eq(config_valid(ctx()),false);data.aria2.main.dir='/tmp/downloads';
 data.aria2.main.rpc_secret='';eq(config_valid(ctx()),false);data.aria2.main.rpc_secret='test-secret';
 data.aria2.main.rpc_secure='true';eq(config_valid(ctx()),false);delete data.aria2.main.rpc_secure;
 data.aria2.other={...data.aria2.main};eq(config_valid(ctx()),false);data.aria2.other.rpc_listen_port='06800';eq(config_valid(ctx()),false);data.aria2.other.rpc_listen_port='6801';eq(config_valid(ctx()),false);data.aria2.other.config_dir='/var/etc/aria2-worker';eq(config_valid(ctx()),true);delete data.aria2.other;
});
test('configuration directory comparison resolves existing parents and refuses nested aliases',()=>{
 symlink(root+'/var/etc',root+'/tmp/alias');
 eq(config_path(ctx(),'/tmp/alias/aria2'),root+'/var/etc/aria2');
 data.aria2.other={...data.aria2.main,rpc_listen_port:'6801',config_dir:'/tmp/alias/aria2/child'};
 eq(config_valid(ctx()),false);data.aria2.other.config_dir='/var/etc/aria2-worker';eq(config_valid(ctx()),true);delete data.aria2.other;
});
test('false DHT values need explicit native extra flags so the daemon default cannot turn DHT on',()=>{
 data.aria2.main.extra_settings=[];eq(config_valid(ctx()),false);
 data.aria2.main.extra_settings=['enable-dht=false','enable-dht=true'];eq(config_valid(ctx()),false);
 data.aria2.main.extra_settings=['enable-dht=false'];eq(config_valid(ctx()),true);
});
test('status joins native instance names, boot state and filesystem readiness without leaking secrets',()=>{
 let st=status(ctx());eq(st.instances,[{name:'main',running:true,configured_enabled:true,directory_exists:true,rpc_port:'6800',rpc_secure:false}]);eq(st.enabled,false);eq(st.config_valid,true);eq(index(sprintf('%J',st),'test-secret'),-1);
 writefile(root+'/etc/rc.d/S99aria2','');eq(status(ctx()).enabled,true);unlink(root+'/etc/rc.d/S99aria2');
 writefile(root+'/tmp/nuci-jobs/aria2/cmd','/etc/init.d/aria2 restart');writefile(root+'/tmp/nuci-jobs/aria2/log','token:test-secret');eq(index(status(ctx()).job.log,'test-secret'),-1);
});
test('allowlisted service actions invoke fixed arguments and invalid config never launches',()=>{
 let ran=[];for(let a in ['start','stop','restart','enable','disable'])service(ctx(ran),a);
 eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'aria2','/etc/init.d/aria2',a]));
 for(let a in [null,{},'constructor','restart;reboot'])eq(service(ctx(ran),a),2);
 data.aria2.main.rpc_secret='';eq(service(ctx(ran),'restart'),2);data.aria2.main.rpc_secret='test-secret';eq(length(ran),5);
});
test('generated config and sessions redact credentials, headers, unknown values and download URIs',()=>{
 writefile(root+'/var/etc/aria2/aria2.conf.main','# generated\ndir=/tmp/downloads\nrpc-secret=test-secret\nheader=Authorization: Bearer secret\nall-proxy=http://user:pass@example.net\ncustom-secret=other-secret\nuser-agent=test-secret\n');
 let r=report(ctx(),'main','config');eq(r.exists,true);eq(index(r.text,'dir=/tmp/downloads'),0);
 for(let secret in ['test-secret','Bearer secret','user:pass','other-secret'])eq(index(r.text,secret),-1);
 writefile(root+'/var/etc/aria2/aria2.session.main','http://example.net/file?token=private\n dir=/tmp/downloads\n header=Authorization: secret\n');
 let sess=report(ctx(),'main','session');eq(index(sess.text,'http://'),-1);eq(index(sess.text,'Authorization'),-1);eq(index(sess.text,'dir=/tmp/downloads')>=0,true);
 eq(redact_file('rpc-listen-port=6800\n'), 'rpc-listen-port=6800\n');
});
test('reports stay within reserved files, reject links and bound large logs at whole-line boundaries',()=>{
 eq(report(ctx(),'../main','config'),2);eq(report(ctx(),'unknown','config'),4);eq(report(ctx(),'main','../shadow'),2);
 symlink('/etc/passwd',root+'/var/etc/aria2/aria2.session.main-link');
 data.aria2.main.log='/etc/shadow';eq(report(ctx(),'main','log'),6);data.aria2.main.log='/var/log/aria2-test.log';
 symlink('/etc/passwd',root+'/var/log/aria2-test.log');eq(report(ctx(),'main','log'),6);unlink(root+'/var/log/aria2-test.log');
 writefile(root+'/var/log/aria2-test.log',replace(sprintf('%70000s',''),' ','x')+'test-secret\nOK test-secret twice test-secret\n');let r=report(ctx(),'main','log');eq(r.truncated,true);eq(r.text,'OK <redacted> twice <redacted>\n');
});
test('truncated detached-job output cannot expose a partial secret at its first line',()=>{
 writefile(root+'/tmp/nuci-jobs/aria2/log',replace(sprintf('%20000s',''),' ','x')+'test-secret\nOK test-secret\n');
 eq(status(ctx()).job.log,'OK <redacted>\n');
});
test('actual debug request lines and Authorization headers never expose relative URIs or encoded credentials',()=>{
 let c=ctx();
 eq(redact_log(c,'GET /nuci/index.html?private-test-token=hidden HTTP/1.1\nAuthorization: Basic opaque-value\nGET /jsonrpc?params=encoded-token HTTP/1.1\n'),'<redacted>\n<redacted>\n<redacted>\n');
 eq(redact_log(c,'Location: /private/file?key=hidden\n'),'<redacted>\n');
 data.aria2.main.extra_settings=['enable-dht=false','http-passwd=extra-secret'];eq(redact_log(c,'extra-secret'),'<redacted>');data.aria2.main.extra_settings=['enable-dht=false'];
});
test('redaction expansion stays within the report budget and never leaves partial credentials',()=>{
 data.aria2.main.rpc_secret='x';writefile(root+'/var/log/aria2-test.log',replace(sprintf('%60000s',''),' ','x')+'\n');
 let r=report(ctx(),'main','log');eq(r.truncated,true);eq(length(r.text)<=65536,true);eq(index(r.text,'x'),-1);data.aria2.main.rpc_secret='test-secret';
});
test('service syslog uses fixed argv and redacts configured tokens and full URIs',()=>{
 let commands=[];let r=report(ctx(null,commands),'','system');eq(commands,[['/sbin/logread','-e','aria2']]);eq(r.text,'RPC token:<redacted> at <redacted>\n');
 eq(redact_log(ctx(),'test-secret test-secret'),'<redacted> <redacted>');
 eq(redact_log(ctx(),'HTTP://example.net/private udp://tracker.example.net/passkey magnet:?xt=private'),'<redacted> <redacted> <redacted>');
});
function clean(p){if(lstat(p)?.type=='directory'){for(let n in lsdir(p)??[])clean(p+'/'+n);rmdir(p);}else unlink(p);}
clean(root);done();
