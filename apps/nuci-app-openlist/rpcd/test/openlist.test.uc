// SPDX-License-Identifier: Apache-2.0
'use strict';
import { open, mkdir, mkdtemp, rmdir, unlink, symlink } from 'fs';
import { test, eq, here, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, setup, service, log } from 'nuci.app.openlist';
import { RUNNER } from 'nuci.job';
const root=mkdtemp('/tmp/nuci-openlist-test-XXXXXX');
for(let d in ['var','var/run','var/run/openlist','var/run/openlist/log','etc','etc/rc.d'])mkdir(root+'/'+d);
function ctx(reply,ran){return {root,ubus:ubus_stub({'service.list':reply}),spawn:a=>{push(ran??[],a);return 0;}};}
test('service state follows procd instances and boot links',()=>{
 eq(status(ctx({})).running,false);
 eq(status(ctx({openlist:{instances:{config:{running:true}}}})).running,true);
 eq(status(ctx({openlist:{instances:{config:{running:false}}}})).running,false);
 let f=open(root+'/etc/rc.d/S99openlist','w');f.close();
 eq(status(ctx({})).enabled,true);unlink(root+'/etc/rc.d/S99openlist');
 eq(status(ctx({})).enabled,false);
 // The app's own procd marker is not the service.
 f=open(root+'/etc/rc.d/S99nuci-openlist','w');f.close();
 eq(status(ctx({})).enabled,false);unlink(root+'/etc/rc.d/S99nuci-openlist');
});
test('setup asks the committed listener on a local address and trusts only a boolean',()=>{
 let ask=(options,reply)=>{let ran=[];let c=ctx({});c.uci={get:(cfg,s,k)=>options[k]};c.run=(argv,max)=>{push(ran,[argv[length(argv)-1],max]);return reply;};return [setup(c),ran];};
 let no='{"code":200,"message":"success","data":{"initialized":false}}';
 eq(ask({},no),[{initialized:false},[['http://127.0.0.1:5244/api/public/init_status',4096]]]);
 eq(ask({listen_addr:'::',listen_http_port:'-1',listen_https_port:'5443'},replace(no,'false','true')),[{initialized:true},[['https://[::1]:5443/api/public/init_status',4096]]]);
 eq(ask({listen_addr:'192.168.1.1'},null),[{initialized:null},[['http://192.168.1.1:5244/api/public/init_status',4096]]]);
 for(let reply in ['','<html>','{"data":{"initialized":"no"}}','{"data":null}','[]'])eq(ask({},reply)[0],{initialized:null});
 for(let bad in [{listen_http_port:'-1'},{listen_http_port:'5244\n1'},{listen_http_port:'80/x'},{listen_addr:'127.0.0.1\n1'},{listen_addr:'evil.example'}])eq(ask(bad,no),[{initialized:null},[]]);
});
test('service actions have no caller-controlled executable or shell',()=>{
 let ran=[];let c=ctx({},ran);
 for(let a in ['start','stop','restart','enable','disable'])service(c,a);
 eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'openlist','/etc/init.d/openlist',a]));
 for(let a in [null,{},1,'restart; reboot','stop\nstart','constructor','reload','log'])eq(service(c,a),2);
 eq(length(ran),5);
});
test('the option that blocks the init script is reported',()=>{
 let c=ctx({});eq(status(c).allowed,false);
 for(let v in ['1','on','true','yes','enabled']){c.uci={get:(cfg,s,k)=>k=='enabled'?v:null};eq(status(c).allowed,true);}
 c.uci={get:(cfg,s,k)=>'0'};eq(status(c).allowed,false);
});
test('listener defaults match init behavior for unset and empty UCI options',()=>{
 let c=ctx({});eq(status(c).listener,{http:'5244',https:'-1',force_https:false});
 c.uci={get:()=>''};eq(status(c).listener,{http:'5244',https:'-1',force_https:false});
 c.uci={get:(cfg,s,k)=>({listen_http_port:'15244',listen_https_port:'15443',listen_force_https:'1'})[k]};
 eq(status(c).listener,{http:'15244',https:'15443',force_https:true});
});
test('logs read only the fixed file with a 64 KiB tail, including an empty/missing file',()=>{
 let c=ctx({});eq(log(c),{exists:false,text:'',truncated:false});
 let path=root+'/var/run/openlist/log/openlist.log';let f=open(path,'w');f.close();
 eq(log(c),{exists:true,text:'',truncated:false});
 f=open(path,'w');f.write('\x1b[33mWARN\x1b[0m[time] small log\n');f.close();eq(log(c),{exists:true,text:'WARN[time] small log\n',truncated:false});
 f=open(path,'w');for(let i=0;i<80;i++)f.write(join('',map([1,2,3,4,5,6,7,8],()=>join('',map([1,2,3,4,5,6,7,8],()=> '0123456789abcdef')))));f.write('TAIL\n');f.close();
 let res=log(c);eq(res.truncated,true);eq(length(res.text),65536);eq(substr(res.text,-5),'TAIL\n');unlink(path);
 symlink('/etc/hostname',path);eq(log(c),{exists:false,text:'',truncated:false});unlink(path);
});
for(let d in ['var/run/openlist/log','var/run/openlist','var/run','var','etc/rc.d','etc'])rmdir(root+'/'+d);rmdir(root);
done();
