// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,open,writefile,readfile,lstat,lsdir,rmdir,unlink,symlink} from 'fs';
import {test,eq,ok,done} from 'harness';
import {ROOT,CHUNK,MAX_FILE,normalize,name_ok,readable,writable,version,mode_number} from 'nuci.app.filebrowser-paths';
import {records,load,prune,save} from 'nuci.app.filebrowser-state';
import {worker} from 'nuci.app.filebrowser-io';
import {list,info,read_range,upload_begin,upload_chunk,upload_finish,upload_abort,remove,make_directory,move} from 'nuci.app.filebrowser';
let root=mkdtemp('/tmp/nuci-fbrowser-test-XXXXXX');
function dir(path){let current=root;for(let p in split(path,'/')){if(!p)continue;current+='/'+p;if(!lstat(current))mkdir(current,448);}}
for(let path in ['/tmp','/etc/config','/overlay','/rom','/proc','/sys','/dev','/mnt/data'])dir(path);
const one='11111111111111111111111111111111',two='22222222222222222222222222222222';
let spawned=[],ctx={root,spawn:a=>{push(spawned,a);return worker({root},a[length(a)-1])?0:2;}};
test('path validation supports ordinary Unicode/spaces and rejects controls, traversal and reserved names',()=>{
 eq(normalize('/mnt//data/文件 name.txt'),'/mnt/data/文件 name.txt');for(let p in ['relative','/tmp/../etc','/tmp/./x','/tmp/a\n','/tmp/a\u0000','/tmp/.nuci-upload-any'])eq(normalize(p),null);eq(name_ok('.hidden'),true);eq(name_ok(b64dec('/w==')),false);eq(name_ok(b64dec('wK8=')),false);eq(name_ok(b64dec('7aCA')),false);eq(mode_number('755'),493);eq(mode_number('4755'),null);
});
test('canonical paths protect UCI/overlay/virtual/internal paths and their symlink aliases',()=>{
 eq(readable(ctx,'/mnt/data'),'/mnt/data');eq(writable(ctx,'/mnt/data/new',false),'/mnt/data/new');for(let p in ['/etc/config/network','/overlay/test','/rom/test','/proc/test',ROOT+'/x'])eq(writable(ctx,p,false),null);eq(writable(ctx,'/etc',true),null);eq(readable(ctx,'/proc'),null);
 symlink(root+'/etc/config',root+'/mnt/data/config-link');eq(writable(ctx,'/mnt/data/config-link/test',false),null);symlink('/etc',root+'/mnt/data/escape');eq(readable(ctx,'/mnt/data/escape'),null);
});
test('directory listing includes hidden files and bounded metadata without following virtual links',()=>{
 writefile(root+'/mnt/data/'+b64dec('/w=='),'unsupported name');writefile(root+'/mnt/data/.hidden','secret');writefile(root+'/mnt/data/plain','hello');symlink(root+'/proc',root+'/mnt/data/processes');let r=list(ctx,'/mnt/data');ok(length(r.entries)>=3);eq(r.entries[0].name!=null,true);let hidden=filter(r.entries,x=>x.name=='.hidden')[0];eq(hidden.size,6);eq(filter(r.entries,x=>x.name=='processes')[0].readable,false);eq(r.truncated,false);for(let entry in r.entries)eq(name_ok(entry.name),true);eq(info(ctx,'/mnt/data/plain').size,5);
});
let first=null;
test('uploads preserve old contents until atomic finish and bind every transfer to its session',()=>{
 first=upload_begin(ctx,one,'/mnt/data/plain',5,true,'');ok(first.id);eq(readfile(root+'/mnt/data/plain'),'hello');eq(upload_chunk(ctx,two,first.id,0,b64enc('other')),6);eq(upload_chunk(ctx,one,first.id,1,b64enc('other')),2);eq(upload_chunk(ctx,one,first.id,0,b64enc('world')),{offset:5});eq(readfile(root+'/mnt/data/plain'),'hello');eq(upload_finish(ctx,two,first.id),6);eq(upload_finish(ctx,one,first.id),{path:'/mnt/data/plain',size:5});eq(readfile(root+'/mnt/data/plain'),'world');eq(load(ctx,first.id,one),null);
});
test('binary chunks, exact offsets, empty files and cancellation work without unbounded buffers',()=>{
 let data='\u0000\u0001\u00ffB',u=upload_begin(ctx,one,'/mnt/data/binary',length(data),false,'644');ok(u.id);eq(upload_chunk(ctx,one,u.id,0,b64enc(data)).offset,length(data));eq(upload_finish(ctx,one,u.id).size,length(data));eq(readfile(root+'/mnt/data/binary'),data);
 let empty=upload_begin(ctx,one,'/mnt/data/empty',0,false,'600');eq(upload_finish(ctx,one,empty.id).size,0);
 let cancel=upload_begin(ctx,one,'/mnt/data/cancel',10,false,'600');eq(upload_chunk(ctx,one,cancel.id,0,b64enc('partial')).offset,7);eq(upload_abort(ctx,one,cancel.id),{});eq(lstat(root+'/mnt/data/cancel'),null);
 let broken=upload_begin(ctx,one,'/mnt/data/broken',10,false,'600'),m=load(ctx,broken.id,one);writefile(root+m.stage,'uncommitted partial');eq(upload_abort(ctx,one,broken.id),{});eq(lstat(root+m.stage),null);
});
test('download ranges verify revision, file type, byte bounds and exact binary data',()=>{
 let m=info(ctx,'/mnt/data/binary'),r=read_range(ctx,one,m.path,0,CHUNK,m.version);eq(b64dec(r.data),readfile(root+'/mnt/data/binary'));eq(r.done,true);eq(read_range(ctx,one,m.path,0,CHUNK,'stale'),6);eq(read_range(ctx,one,m.path,0,CHUNK+1,m.version),2);eq(read_range(ctx,'0',m.path,0,CHUNK,m.version),2);eq(read_range(ctx,one,'/mnt/data',0,CHUNK,info(ctx,'/mnt/data').version),8);eq(spawned[0][0],'/usr/bin/timeout');eq(slice(spawned[0],1,4),['-k','1','3']);
});
test('replacement conflicts, final symlinks and hardlinked stages are refused',()=>{
 let u=upload_begin(ctx,one,'/mnt/data/plain',3,true,'600');eq(upload_chunk(ctx,one,u.id,0,b64enc('new')).offset,3);unlink(root+'/mnt/data/plain');writefile(root+'/mnt/data/plain','changed separately');eq(upload_finish(ctx,one,u.id),6);eq(upload_abort(ctx,one,u.id),{});eq(readfile(root+'/mnt/data/plain'),'changed separately');
 symlink(root+'/mnt/data/plain',root+'/mnt/data/alias');eq(upload_begin(ctx,one,'/mnt/data/alias',1,true,'600'),6);eq(upload_begin(ctx,one,'/mnt/data/plain',1,false,'600'),6);
 let h=upload_begin(ctx,one,'/mnt/data/hard',1,false,'600'),m=load(ctx,h.id,one);system(['/bin/ln',root+m.stage,root+'/mnt/data/second-link']);eq(upload_chunk(ctx,one,h.id,0,b64enc('x')),6);unlink(root+'/mnt/data/second-link');upload_abort(ctx,one,h.id);
});
test('file management is nonrecursive, revision checked and does not overwrite other entries',()=>{
 eq(make_directory(ctx,'/mnt/data/folder'),{});let f=info(ctx,'/mnt/data/folder');eq(move(ctx,f.path,'/mnt/data/renamed',f.version),{});eq(remove(ctx,'/mnt/data/renamed',info(ctx,'/mnt/data/renamed').version),{});
 let p=info(ctx,'/mnt/data/plain');eq(move(ctx,p.path,'/mnt/data/binary',p.version),6);eq(remove(ctx,p.path,'stale'),6);eq(remove(ctx,p.path,p.version),{});eq(remove(ctx,'/mnt/data',info(ctx,'/mnt/data').version),9);eq(make_directory(ctx,'/etc/config/new'),6);
});
test('quotas and expiry clean only owned inactive staging files',()=>{
 let expired=upload_begin(ctx,one,'/mnt/data/expired',1,false,'600'),expired_m=load(ctx,expired.id,one);expired_m.updated=time()-901;save(ctx,expired.id,expired_m);eq(upload_chunk(ctx,one,expired.id,0,b64enc('x')),6);eq(load(ctx,expired.id,one),null);let ids=[];for(let i=0;i<8;i++){let u=upload_begin(ctx,one,'/mnt/data/quota'+i,1,false,'600');ok(u.id);push(ids,u.id);}eq(upload_begin(ctx,one,'/mnt/data/ninth',1,false,'600'),9);for(let id in ids){let m=load(ctx,id,one);m.updated=time()-901;save(ctx,id,m);}prune(ctx);eq(length(records(ctx)),0);
});
test('moving a physical ancestor of a symlinked UCI root is refused',()=>{
 for(let path in ['/alt/etc','/alt/mnt/config-store','/alt/tmp'])dir(path);symlink(root+'/alt/mnt/config-store',root+'/alt/etc/config');let other={root:root+'/alt'};eq(writable(other,'/mnt/config-store/network',false),null);eq(writable(other,'/mnt',true),null);
});
function clean(path){let s=lstat(path);if(s?.type=='directory'){for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(s)unlink(path);}
clean(root);done();
