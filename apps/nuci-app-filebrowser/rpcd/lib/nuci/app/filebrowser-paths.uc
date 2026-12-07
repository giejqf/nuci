// SPDX-License-Identifier: Apache-2.0
'use strict';
import {lstat,stat,realpath} from 'fs';
import {context} from 'nuci.util';
const ROOT='/tmp/nuci-filebrowser',CHUNK=32768,MAX_FILE=268435456;
function under(path,base){return base=='/'?substr(path,0,1)=='/':path==base||index(path,base+'/')==0;}
function utf8_ok(v){for(let i=0;i<length(v);i++){let a=ord(substr(v,i,1));if(a<128)continue;let n=a>=194&&a<=223?1:a>=224&&a<=239?2:a>=240&&a<=244?3:0;if(!n||i+n>=length(v))return false;let b=ord(substr(v,i+1,1));if(a==224&&b<160||a==237&&b>159||a==240&&b<144||a==244&&b>143)return false;for(let j=1;j<=n;j++){let c=ord(substr(v,i+j,1));if(c<128||c>191)return false;}i+=n;}return true;}
function name_ok(v){if(type(v)!='string'||!utf8_ok(v)||!length(v)||length(v)>255||v=='.'||v=='..'||index(v,'/')>=0||index(v,'.nuci-upload-')==0)return false;for(let i=0;i<length(v);i++){let n=ord(substr(v,i,1));if(n<32||n==127)return false;}return true;}
function normalize(v){if(type(v)!='string'||length(v)>1024||substr(v,0,1)!='/')return null;let parts=[];for(let p in split(v,'/')){if(!length(p))continue;if(!name_ok(p))return null;push(parts,p);}return '/'+join('/',parts);}
function parent(path){let p=split(path,'/');pop(p);return join('/',p)||'/';}
function join_path(dir,name){return (dir=='/'?'':dir)+'/'+name;}
function same_inode(a,b){return a!=null&&b!=null&&a.inode==b.inode&&a.dev.major==b.dev.major&&a.dev.minor==b.dev.minor;}
function version(s){return s?join(':',[s.dev.major,s.dev.minor,s.inode,s.size,s.mtime,s.ctime]):'';}
function identity(s){return s?join(':',[s.dev.major,s.dev.minor,s.inode]):'';}
function relative(c,path){if(!c.root)return path;if(path==c.root)return '/';return index(path,c.root+'/')==0?substr(path,length(c.root)):null;}
function denied(ctx,path,write_,ancestor){let c=context(ctx),blocks=[ROOT,'/proc','/sys','/dev'];if(write_)push(blocks,'/etc/config','/overlay','/rom');
 for(let p in blocks){if(under(path,p)||ancestor&&(path=='/'||under(p,path)))return true;let actual=realpath(c.root+p),resolved=actual?relative(c,actual):null;if(resolved!=null&&(under(path,resolved)||ancestor&&under(resolved,path)))return true;}
 let probe=path;for(let i=0;i<128;i++){let s=stat(c.root+probe);if(s?.type=='directory')for(let p in blocks)if(same_inode(s,stat(c.root+p)))return true;if(probe=='/')break;probe=parent(probe);}return false;
}
function readable(ctx,path){let c=context(ctx),clean=normalize(path);if(!clean||denied(c,clean,false,false))return null;let actual=realpath(c.root+clean),relative_=actual?relative(c,actual):null;return relative_!=null&&normalize(relative_)!=null&&!denied(c,relative_,false,false)?relative_:null;}
function writable(ctx,path,ancestor){let c=context(ctx),clean=normalize(path);if(!clean||clean=='/'||denied(c,clean,true,ancestor))return null;let dir=realpath(c.root+parent(clean)),p=dir?relative(c,dir):null;if(p==null||normalize(p)==null||stat(dir)?.type!='directory')return null;let out=join_path(p,pop(split(clean,'/')));return denied(c,out,true,ancestor)?null:out;}
function metadata(s){return s?{type:s.type,size:s.size,mtime:s.mtime,mode:s.mode&4095,uid:s.uid,gid:s.gid,version:version(s)}:null;}
function mode_number(v){if(type(v)!='string'||match(v,/^[0-7]{3}$/)==null)return null;return (ord(substr(v,0,1))-48)*64+(ord(substr(v,1,1))-48)*8+ord(substr(v,2,1))-48;}
export {ROOT,CHUNK,MAX_FILE,under,utf8_ok,name_ok,normalize,parent,join_path,same_inode,version,identity,relative,denied,readable,writable,metadata,mode_number};
