// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,lstat,stat,lsdir,readfile,unlink,rmdir,symlink} from 'fs';
import {test,eq,ok,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {spec,sanitize,path_ok,command_ok,token_ok} from 'nuci.app.docker-spec';
import {create,write,transfer,transfer_create,transfer_seal,transfer_write,transfer_read,transfer_drop,locate} from 'nuci.app.docker-files';
import {settings,demux,http} from 'nuci.app.docker-http';
import {mount_type,refusal} from 'nuci.app.docker-worker';
import {status,refresh,request,job,cancel,service,upload_begin,upload_chunk,transfer_get,transfer_remove,job_remove,console_begin,console_status,console_write,console_close} from 'nuci.app.docker';
import {RUNNER} from 'nuci.job';
let root=mkdtemp('/tmp/nuci-docker-test-XXXXXX');for(let d in ['tmp','proc','opt','etc','etc/rc.d'])mkdir(root+'/'+d,448);
let data={dockerd:{globals:{'.type':'globals',data_root:'/opt/docker'},registry:{'.type':'auth',password:'private-registry'}},nuci_docker:{main:{'.type':'main',socket:'/tmp/docker.sock',api_version:'auto'}}},spawned=[],ctx={root,uci:uci_stub(data),spawn:a=>{push(spawned,a);return 0;},ubus:ubus_stub({'service.list':{'nuci-dockerd':{instances:{main:{running:true,command:['private-proxy']}}}}})};
test('operation allowlist validates identifiers, JSON, paths, commands and destructive confirmation',()=>{
 for(let pair in [['container.start',{id:'worker'}],['container.create',{name:'new',spec:{Image:'example/image:v1',HostConfig:{Memory:16777216}}}],['network.create',{spec:{Name:'private'}}],['volume.create',{spec:{Name:'data'}}],['image.pull',{image:'localhost:5000/example:v1'}],['container.exec',{id:'worker',command:['/bin/echo','literal;$(value)']}],['system.prune',{kind:'images',confirm:true}]])ok(spec(pair[0],pair[1]),pair[0]);
 for(let pair in [['container.start',{id:'../host'}],['container.exec',{id:'worker',command:['bad\u0000']}],['container.archive_get',{id:'worker',path:'/etc/../shadow'}],['system.prune',{kind:'volumes',confirm:false}],['network.remove',{id:'host'}],['image.pull',{image:'--help'}],['engine.raw',{path:'/secrets'}]])eq(spec(pair[0],pair[1]),null);
 eq(spec('container.top',{id:'worker'}).path,'/containers/worker/top?ps_args=w');eq(spec('container.top',{id:'worker',ps_flags:'w;reboot'}),null);eq(spec('image.push',{id:'localhost:5000/example:v1'}).path,'/images/localhost%3A5000%2Fexample/push?tag=v1');eq(token_ok('../job-123456'),false);eq(path_ok('/tmp/a\n'),false);eq(command_ok([]),false);
});
test('text after a line break never passes a check',()=>{
 let bad='ok\nevil';
 for(let pair in [['container.start',{id:bad}],['container.rename',{id:'a',name:bad}],['container.create',{name:bad,spec:{Image:'a'}}],['container.create',{spec:{Image:bad}}],['container.kill',{id:'a',signal:'TERM\nx'}],['container.top',{id:'a',ps_flags:'w\nx'}],['container.exec',{id:'a',command:['ls'],user:bad}],['container.archive_get',{id:'a',path:'/ok\nevil'}],['container.archive_put',{id:'a',path:'/',upload:'upload-abcdef\nx'}],['image.pull',{image:bad}],['image.pull',{image:'a',auth:bad}],['image.tag',{id:'a',repo:'b',tag:bad}],['image.build',{tag:'a',upload:'upload-abcdef',dockerfile:bad}],['image.commit',{container:bad,repo:'a'}],['network.create',{spec:{Name:bad}}],['network.connect',{id:'a',container:bad}],['volume.create',{spec:{Name:bad}}],['volume.remove',{id:bad}]])eq([pair[0],spec(pair[0],pair[1])],[pair[0],null]);
 for(let id in ['job-abcdef\nx','upload-abcdef\n'])eq([job(ctx,id),cancel(ctx,id),job_remove(ctx,id),transfer_remove(ctx,id),console_close(ctx,id)],[2,2,2,2,2]);
 eq(service(ctx,'stop\nreboot'),2);
});
test('the file system of the data directory is that of its nearest mount',()=>{
 write(root+'/proc/mounts','/dev/root /rom squashfs ro 0 0\noverlayfs:/overlay / overlay rw 0 0\n/dev/sda1 /mnt/data ext4 rw 0 0\n');
 eq(mount_type(ctx,'/opt/docker/'),'overlay');eq(mount_type(ctx,'/mnt/data'),'ext4');eq(mount_type(ctx,'/mnt/data/docker'),'ext4');eq(mount_type(ctx,'/mnt/database'),'overlay');
 write(root+'/proc/mounts','');eq(mount_type(ctx,'/opt'),null);
});
test('public inventory strips environment, labels, credentials and event attributes with row limits',()=>{
 let input={Id:'id',Names:['/worker'],Env:['SECRET=private'],Labels:{secret:'private'},NetworkSettings:{Networks:{private:{}}},Ports:[]};
 let rows=[];for(let i=0;i<501;i++)push(rows,input);eq(length(sanitize('containers',rows)),500);eq(index(sprintf('%J',sanitize('containers',rows)),'SECRET'),-1);eq(sanitize('containers',[input])[0].name,'worker');
 eq(index(sprintf('%J',sanitize('info',{Name:'router',HTTPProxy:'private',RegistryConfig:{secret:'private'}})),'private'),-1);
 eq(index(sprintf('%J',sanitize('events',[{Actor:{ID:'id',Attributes:{secret:'private'}},Type:'container',Action:'start'}])),'private'),-1);
 // The Engine puts the command line of an exec into the action.
 eq(map(sanitize('events',[{Action:'exec_create: /bin/sh -c login --password private\nsecond'},{Action:'exec_start: id'},{Action:'health_status: healthy'},{status:'die'}]),e=>e.action),['exec_create','exec_start','health_status: healthy','die']);
});
test('chunked transfers enforce exact offsets, declared lengths, private modes and live-worker exclusion',()=>{
 let u=upload_begin(ctx,5);ok(u.id);eq(upload_chunk(ctx,u.id,1,b64enc('abc')),2);eq(upload_chunk(ctx,u.id,0,b64enc('abc')),{offset:3});eq(upload_chunk(ctx,u.id,3,b64enc('toolong')),2);eq(upload_chunk(ctx,u.id,3,b64enc('de')),{offset:5});eq(transfer(ctx,u.id).done,true);eq(readfile(transfer(ctx,u.id).file),'abcde');
 eq(lstat(transfer(ctx,u.id).file).perm.group_read,false);eq(transfer_get(ctx,u.id,0,5),2);
 mkdir(root+'/proc/123',448);write(root+'/proc/123/stat','active');write(locate(ctx,u.id)+'/use.json',sprintf('%J',{pid:123}));eq(transfer_remove(ctx,u.id),2);unlink(root+'/proc/123/stat');eq(transfer_remove(ctx,u.id),{removed:true});eq(upload_begin(ctx,268435457),2);
});
test('downloads require sealing and bounded reads, while symlink storage is refused',()=>{
 let d=transfer_create(ctx,'download'),tr=transfer(ctx,d.id);write(tr.file,'archive');eq(transfer_read(ctx,d.id,0,7),null);ok(transfer_seal(ctx,d.id));eq(transfer_read(ctx,d.id,0,3),{data:b64enc('arc'),offset:3,size:7,done:false});eq(transfer_read(ctx,d.id,3,32769),null);ok(transfer_drop(ctx,d.id));
 symlink('/tmp',root+'/opt/link');data.dockerd.globals.data_root='/opt/link';eq(transfer_create(ctx,'upload',1),null);data.dockerd.globals.data_root='/opt/docker';
});
test('management jobs keep operation payloads out of argv and expose only selected results',()=>{
 let r=request(ctx,'container.create',sprintf('%J',{spec:{Image:'example:v1',Env:['SECRET=private']}}));ok(r.id);eq(spawned[length(spawned)-1],[RUNNER,'docker-action','/usr/libexec/nuci/docker-worker','request',r.id]);eq(index(sprintf('%J',job(ctx,r.id)),'SECRET'),-1);eq(job(ctx,r.id).running,false);eq(cancel(ctx,r.id),{canceled:true});eq(job_remove(ctx,r.id),{removed:true});eq(request(ctx,'engine.raw','{}'),2);eq(service(ctx,'stop;reboot'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'docker-service','/etc/init.d/nuci-dockerd','stop']);
});
test('status and refresh use sanitized snapshots and fixed detached commands',()=>{
 let s=status(ctx);eq(s.daemon_running,true);eq(s.boot,false);eq(index(sprintf('%J',s),'private'),-1);let r=refresh(ctx);ok(r.id);eq(spawned[length(spawned)-1],[RUNNER,'docker-refresh','/usr/libexec/nuci/docker-worker','refresh',r.id]);
});
test('console tokens, input limits, output offsets and close requests stay bounded',()=>{
 let r=console_begin(ctx,sprintf('%J',{id:'worker',command:['/bin/sh']}));ok(r.id);eq(spawned[length(spawned)-1],[RUNNER,'docker-console','/usr/libexec/nuci/docker-worker','console',r.id]);eq(console_write(ctx,r.id,b64enc('hello')),2);
 let dir=locate(ctx,r.id);write(dir+'/console.json',sprintf('%J',{running:false,base:2,total:7,data:b64enc('hello')}));eq(console_status(ctx,r.id,0),{running:false,error:null,data:b64enc('hello'),offset:7,truncated:true});eq(console_status(ctx,r.id,-1),2);eq(console_close(ctx,r.id),{closing:true});eq(console_close(ctx,'job-abcdef'),2);
});
test('HTTP requests keep credentials in private header files and decode multiplexed stdout',()=>{
 let dir=create(ctx,'job').dir,seen=[];let c={...ctx,run:a=>{seen=a;let i=index(a,'--header');ok(i>=0);let header=substr(a[i+1],1);ok(index(readfile(header),'X-Registry-Auth: ')===0);eq(lstat(header).perm.other_read,false);write(a[index(a,'--output')+1],'{}');return sprintf('%J',{http_code:200,exitcode:0});}};
 let r=http(c,dir,'GET','/info',{auth:{password:'private'}});eq(r.code,200);eq(index(join(' ',seen),'private'),-1);eq(lstat(dir+'/headers'),null);eq(demux('\u0001\u0000\u0000\u0000\u0000\u0000\u0000\u0003abc'),'abc');eq(settings(ctx).version,'auto');
});
test('identifiers, tags, users and profiles end at their length limits',()=>{
 let of=n=>join('',map(split(sprintf('%'+n+'s',''),''),()=>'a')),ok_at=(limit,make)=>{ok(make(of(limit)));eq(make(of(limit+1)),null);};
 ok_at(128,v=>spec('container.start',{id:v}));ok_at(128,v=>spec('image.tag',{id:'demo',repo:'demo',tag:v}));
 ok_at(64,v=>spec('container.exec',{id:'worker',command:['id'],user:v}));ok_at(64,v=>spec('image.pull',{image:'demo',auth:v}));
 eq(spec('image.pull',{image:'demo',auth:5}),null);
});
test('a refusal carries the reason the Engine gives, bounded, and only for error codes',()=>{
 let file=root+'/refusal',of=(code,body,size)=>{write(file,body);return refusal({code,file,size:size??length(body)});};
 eq(of(404,'{"message":"No such container: gone"}\n'),'No such container: gone');eq(of(200,'{"message":"fine"}'),null);
 eq(of(500,'not json'),null);eq(of(500,'{"message":{"a":1}}'),null);eq(length(of(500,sprintf('%J',{message:sprintf('%2000s','x')}))),1000);eq(of(500,'{}',70000),null);eq(refusal({code:500,file:root+'/missing',size:0}),null);
});
function clean(path){let s=lstat(path);if(s?.type=='directory'){for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(s)unlink(path);}
clean(root);done();
