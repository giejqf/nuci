// SPDX-License-Identifier: Apache-2.0
'use strict';
import {lstat,stat,realpath} from 'fs';
import {context} from 'nuci.util';
const ROOT='/tmp/nuci-filebrowser',CHUNK=32768,MAX_FILE=268435456;
function under(path,base){return base=='/'?substr(path,0,1)=='/':path==base||index(path,base+'/')==0;}
// Valid UTF-8; with `plain`, without control characters too.
function utf8_ok(v,plain){let len=length(v);for(let i=0;i<len;i++){let a=ord(v,i);if(plain&&(a<32||a==127))return false;if(a<128)continue;let n=a>=194&&a<=223?1:a>=224&&a<=239?2:a>=240&&a<=244?3:0;if(!n||i+n>=len)return false;let b=ord(v,i+1);if(a==224&&b<160||a==237&&b>159||a==240&&b<144||a==244&&b>143)return false;for(let j=1;j<=n;j++){let c=ord(v,i+j);if(c<128||c>191)return false;}i+=n;}return true;}
function name_ok(v){return type(v)=='string'&&length(v)>0&&length(v)<=255&&v!='.'&&v!='..'&&index(v,'/')<0&&index(v,'.nuci-upload-')!=0&&utf8_ok(v,true);}
// A listing checks a thousand paths that share a directory. It passes one `memo`
// to the checks below, so that names, protected roots and parents are looked at
// once per request. Calls that act on a path never pass one: they check afresh.
function memo(){return {names:{},blocks:{},dirs:{read:{},write:{}},parents:{}};}
function known_name(v,seen){if(!seen)return name_ok(v);return seen.names[v]??=name_ok(v);}
function normalize(v,seen){if(type(v)!='string'||length(v)>1024||substr(v,0,1)!='/')return null;let parts=[];for(let p in split(v,'/')){if(!length(p))continue;if(!known_name(p,seen))return null;push(parts,p);}return '/'+join('/',parts);}
function parent(path){let p=split(path,'/');pop(p);return join('/',p)||'/';}
function join_path(dir,name){return (dir=='/'?'':dir)+'/'+name;}
function same_inode(a,b){return a!=null&&b!=null&&a.inode==b.inode&&a.dev.major==b.dev.major&&a.dev.minor==b.dev.minor;}
function version(s){return s?join(':',[s.dev.major,s.dev.minor,s.inode,s.size,s.mtime,s.ctime]):'';}
function identity(s){return s?join(':',[s.dev.major,s.dev.minor,s.inode]):'';}
function relative(c,path){if(!c.root)return path;if(path==c.root)return '/';return index(path,c.root+'/')==0?substr(path,length(c.root)):null;}
// Paths to refuse (as named and as resolved) and the inodes behind them.
function protected_roots(c,write_){let paths={},stats=[];for(let p in [ROOT,'/proc','/sys','/dev',...(write_?['/etc/config','/overlay','/rom']:[])]){let actual=realpath(c.root+p),resolved=actual?relative(c,actual):null,s=stat(c.root+p);paths[p]=p+'/';if(resolved!=null)paths[resolved]=resolved=='/'?'/':resolved+'/';if(s)push(stats,s);}return {paths,stats};}
// Bind mounts and other aliases: no directory on the way may be a protected one.
function aliased(c,path,blocks,known){let hit=known?.[path];if(hit!=null)return hit;let s=stat(c.root+path);hit=false;if(s?.type=='directory')for(let b in blocks.stats)if(same_inode(s,b))hit=true;if(!hit&&path!='/')hit=aliased(c,parent(path),blocks,known);if(known)known[path]=hit;return hit;}
function denied(c,path,write_,ancestor,seen){let kind=write_?'write':'read',blocks=seen?.blocks[kind]??protected_roots(c,write_);if(seen)seen.blocks[kind]=blocks;
 if(ancestor&&path=='/')return true;for(let p,prefix in blocks.paths)if(path==p||index(path,prefix)==0||ancestor&&under(p,path))return true;
 return aliased(c,path,blocks,seen?.dirs[kind]);
}
function readable(ctx,path,seen){let c=context(ctx),clean=normalize(path,seen);if(!clean||denied(c,clean,false,false,seen))return null;let actual=realpath(c.root+clean),relative_=actual?relative(c,actual):null;return relative_==clean||relative_!=null&&normalize(relative_,seen)!=null&&!denied(c,relative_,false,false,seen)?relative_:null;}
function real_parent(c,dir,seen){let known=seen?.parents[dir];if(known!=null)return known;let actual=realpath(c.root+dir),p=actual?relative(c,actual):null;if(p==null||normalize(p,seen)==null||stat(actual)?.type!='directory')return null;if(seen)seen.parents[dir]=p;return p;}
function writable(ctx,path,ancestor,seen){let c=context(ctx),clean=normalize(path,seen);if(!clean||clean=='/'||denied(c,clean,true,ancestor,seen))return null;let p=real_parent(c,parent(clean),seen);if(p==null)return null;let out=join_path(p,pop(split(clean,'/')));return out!=clean&&denied(c,out,true,ancestor,seen)?null:out;}
function metadata(s){return s?{type:s.type,size:s.size,mtime:s.mtime,mode:s.mode&4095,uid:s.uid,gid:s.gid,version:version(s)}:null;}
function mode_number(v){if(type(v)!='string'||match(v,/^[0-7]{3}$/s)==null)return null;return (ord(substr(v,0,1))-48)*64+(ord(substr(v,1,1))-48)*8+ord(substr(v,2,1))-48;}
export {ROOT,CHUNK,MAX_FILE,memo,under,utf8_ok,name_ok,normalize,parent,join_path,same_inode,version,identity,relative,denied,readable,writable,metadata,mode_number};
