// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,readfile,lstat,stat,lsdir,rmdir,unlink,symlink,readlink,chmod} from 'fs';
import {test,eq,ok,done} from 'harness';
import {version,ROOT} from 'nuci.app.filebrowser-paths';
import {load,records} from 'nuci.app.filebrowser-state';
import {upload_abort,upload_chunk,upload_finish} from 'nuci.app.filebrowser';
import {edit_begin,accounts,properties,duplicate,copy_status,copy_cancel,worker,finalize,cleanup,scan} from 'nuci.app.filemanager';
import {worker as transfer_worker} from 'nuci.app.filebrowser-io';
let root=mkdtemp('/tmp/nuci-fmanager-test-XXXXXX');
function dir(path){let current=root;for(let p in split(path,'/')){if(!p)continue;current+='/'+p;if(!lstat(current))mkdir(current,448);}}
for(let p in ['/tmp','/etc/config','/proc','/sys','/dev','/overlay','/rom','/mnt/data/tree/sub'])dir(p);
const one='11111111111111111111111111111111',two='22222222222222222222222222222222';
let calls=[],ctx={root,spawn:a=>{push(calls,a);if(a[0]=='/usr/libexec/nuci/run-job')return 0;if(a[0]=='/usr/bin/timeout'){let id=a[5];return (a[4]=='/usr/libexec/nuci/filebrowser-io'?transfer_worker({root},id):worker({root},id,a[6]))?0:1;}return system(a);}};
function finish(id){let rc=worker(ctx,id,'copy')?0:1;ok(finalize(ctx,id,rc));return copy_status(ctx,one,id);}
writefile(root+'/mnt/data/text','original');
test('editor begin checks opened revision, size and preserves old bytes until commit',()=>{
 let path='/mnt/data/text',rev=version(lstat(root+path));eq(edit_begin(ctx,one,path,'stale',4),6);eq(length(records(ctx)),0);eq(edit_begin(ctx,one,path,rev,1048577),2);let u=edit_begin(ctx,one,path,rev,4);ok(u.id);eq(readfile(root+path),'original');eq(upload_chunk(ctx,one,u.id,0,b64enc('edit')),{offset:4});eq(upload_finish(ctx,one,u.id).size,4);eq(readfile(root+path),'edit');
});
test('metadata uses fixed timeout and rejects protected paths, symlinks, stale revisions and invalid IDs/modes',()=>{
 let p='/mnt/data/text',rev=version(lstat(root+p));eq(properties(ctx,one,p,rev,'644',0,0),{});eq(lstat(root+p).mode&511,420);eq(slice(calls[length(calls)-1],0,5),['/usr/bin/timeout','-k','1','3','/usr/libexec/nuci/filemanager-work']);eq(properties(ctx,one,p,'stale','600',0,0),6);eq(properties(ctx,one,p,rev,'4755',0,0),2);eq(properties(ctx,one,p,rev,'600',-1,0),2);eq(properties(ctx,one,'/etc/config/network','','600',0,0),6);symlink(root+p,root+'/mnt/data/link');eq(properties(ctx,one,'/mnt/data/link',version(lstat(root+'/mnt/data/link')),'600',0,0),8);
});
test('account choices project only bounded names and IDs, never hashes or shell/home fields',()=>{
 writefile(root+'/etc/passwd','root:private:0:0:Root:/root:/bin/ash\nrouter:x:1000:1000::/:/bin/false\nbad:x:-1:0::::\n');writefile(root+'/etc/group','root:secret:0:\ndaemon:x:1:\n');eq(accounts(ctx),{users:[{name:'root',id:0},{name:'router',id:1000}],groups:[{name:'root',id:0},{name:'daemon',id:1}]});
});
test('recursive copy preserves bytes and symlinks without following them, strips special bits and publishes once',()=>{
 writefile(root+'/mnt/data/tree/sub/data','binary\u0000bytes');chmod(root+'/mnt/data/tree/sub/data',3565);symlink('/etc/config/network',root+'/mnt/data/tree/alias');let u=duplicate(ctx,one,'/mnt/data/tree','/mnt/data/copied',version(lstat(root+'/mnt/data/tree')));ok(u.id);eq(lstat(root+'/mnt/data/copied'),null);let m=load(ctx,u.id,one);eq(lstat(root+m.stage).mode&511,448);eq(copy_status(ctx,two,u.id),6);eq(copy_cancel(ctx,two,u.id),6);let result=finish(u.id);eq(result.ok,true);eq(result.nodes,4);eq(readfile(root+'/mnt/data/copied/sub/data'),'binary\u0000bytes');eq(readlink(root+'/mnt/data/copied/alias'),'/etc/config/network');eq(lstat(root+'/mnt/data/copied/sub/data').mode&3584,0);eq(lstat(root+m.stage),null);
});
test('copy cancellation is session owned and preserves existing files while removing staging',()=>{
 let p='/mnt/data/text',u=duplicate(ctx,one,p,'/mnt/data/cancelled',version(lstat(root+p)));ok(u.id);let m=load(ctx,u.id,one);eq(copy_cancel(ctx,one,u.id),{pending:true});let result=finish(u.id);eq(result.cancelled,true);eq(result.ok,false);eq(lstat(root+'/mnt/data/cancelled'),null);eq(lstat(root+m.stage),null);eq(readfile(root+p),'edit');
});
test('conflicting destinations and protected trees refuse publication; unfinished jobs serialize',()=>{
 let p='/mnt/data/text',rev=version(lstat(root+p));eq(duplicate(ctx,one,p,p,rev),6);eq(duplicate(ctx,one,'/etc','/mnt/data/etc',version(lstat(root+'/etc'))),6);eq(duplicate(ctx,one,'/mnt/data/tree','/mnt/data/tree/inside',version(lstat(root+'/mnt/data/tree'))),6);let u=duplicate(ctx,one,p,'/mnt/data/raced',rev);ok(u.id);eq(duplicate(ctx,one,p,'/mnt/data/second',rev),6);writefile(root+'/mnt/data/raced','external');eq(finish(u.id).ok,false);eq(readfile(root+'/mnt/data/raced'),'external');
});
test('copy traversal rejects special files, deep trees and over-budget byte totals',()=>{
 let m={dir:root+'/none'},counts={nodes:4096,bytes:0};eq(scan(ctx,m,'/mnt/data/text',0,counts),false);eq(scan(ctx,m,'/mnt/data/text',33,{nodes:0,bytes:0}),false);eq(scan(ctx,m,'/mnt/data/text',0,{nodes:0,bytes:268435456}),false);system(['/usr/bin/mkfifo',root+'/mnt/data/pipe']);eq(scan(ctx,m,'/mnt/data/pipe',0,{nodes:0,bytes:0}),false);
});
test('cleanup cancels active work, then removes only finished owned state without deleting published copies',()=>{
 let p='/mnt/data/text',u=duplicate(ctx,one,p,'/mnt/data/cleanup-cancel',version(lstat(root+p)));ok(u.id);eq(cleanup(ctx),false);eq(finish(u.id).cancelled,true);eq(cleanup(ctx),true);eq(length(records(ctx)),0);eq(readfile(root+'/mnt/data/copied/sub/data'),'binary\u0000bytes');eq(lstat(root+'/mnt/data/cleanup-cancel'),null);
});
test('a valid line does not carry other text past the checks, and copies need a session',()=>{
 let p='/mnt/data/text',rev=version(lstat(root+p));eq(properties(ctx,one,p,rev,'644\n4755',0,0),2);eq(properties(ctx,one+'\n',p,rev,'644',0,0),2);eq(properties(ctx,one,p+'\n',rev,'644',0,0),6);eq(edit_begin(ctx,one,p+'\n/x',rev,4),6);
 for(let to in ['/mnt/data/a\nb','/mnt/data/x\n/etc/config/y'])eq(duplicate(ctx,one,p,to,rev),6);let u=duplicate(ctx,one,p,'/mnt/data/owned',rev);ok(u.id);for(let sid in [null,'']){eq(copy_status(ctx,sid,u.id),2);eq(copy_cancel(ctx,sid,u.id),2);}eq(copy_status(ctx,one,u.id+'\n'),6);eq(finish(u.id).ok,true);
 writefile(root+'/etc/passwd','root:x:0:0::/:\nbad name:x:5:5::/:\nlong:x:12x:5::/:\n');eq(accounts(ctx).users,[{name:'root',id:0}]);eq(cleanup(ctx),true);
});
function clean(path){let s=lstat(path);if(s?.type=='directory'){chmod(path,448);for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(s)unlink(path);}
clean(root);done();
