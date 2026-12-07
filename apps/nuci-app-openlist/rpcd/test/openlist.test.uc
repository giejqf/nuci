// SPDX-License-Identifier: Apache-2.0
'use strict';
import { open, mkdir, mkdtemp, rmdir, unlink, symlink } from 'fs';
import { test, eq, here, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, service, log } from 'nuci.app.openlist';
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
});
test('service actions have no caller-controlled executable or shell',()=>{
 let ran=[];let c=ctx({},ran);
 for(let a in ['start','stop','restart','enable','disable'])service(c,a);
 eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'openlist','/etc/init.d/openlist',a]));
 for(let a in [null,{},1,'restart; reboot','constructor','reload','log'])eq(service(c,a),2);
 eq(length(ran),5);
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
 f=open(path,'w');f.write('small log\n');f.close();eq(log(c),{exists:true,text:'small log\n',truncated:false});
 f=open(path,'w');for(let i=0;i<80;i++)f.write(join('',map([1,2,3,4,5,6,7,8],()=>join('',map([1,2,3,4,5,6,7,8],()=> '0123456789abcdef')))));f.write('TAIL\n');f.close();
 let res=log(c);eq(res.truncated,true);eq(length(res.text),65536);eq(substr(res.text,-5),'TAIL\n');unlink(path);
 symlink('/etc/hostname',path);eq(log(c),{exists:false,text:'',truncated:false});unlink(path);
});
for(let d in ['var/run/openlist/log','var/run/openlist','var/run','var','etc/rc.d','etc'])rmdir(root+'/'+d);rmdir(root);
done();
