// SPDX-License-Identifier: Apache-2.0
'use strict';
import {lstat,stat,mkdir,mkdtemp,open,readfile,rename,unlink,rmdir,opendir} from 'fs';
import {context} from 'nuci.util';
import {ROOT,version,identity} from 'nuci.app.filebrowser-paths';
function owner(c,s){return s?.uid==(c.root?lstat(c.root)?.uid:0);}
function sid_ok(v){return type(v)=='string'&&length(v)==32&&match(v,/^[a-f0-9]+$/s)!=null&&v!='00000000000000000000000000000000';}
function token(v){return type(v)=='string'&&match(v,/^transfer-[A-Za-z0-9]{6}$/s)!=null;}
function base(ctx){let c=context(ctx),s=lstat(c.root+ROOT);return s?s.type=='directory'&&owner(c,s)&&!s.perm.group_write&&!s.perm.other_write:!!mkdir(c.root+ROOT,448);}
function write(path,data){let f=open(path,'we',384);if(!f)return false;let n=f.write(data);f.close();return n==length(data);}
function json_file(path){let s=lstat(path);if(s?.type!='file'||s.size>65536)return null;try{return json(readfile(path));}catch(e){return null;}}
function save(ctx,id,m){let c=context(ctx),dir=c.root+ROOT+'/'+id;return token(id)&&write(dir+'/meta.tmp',sprintf('%J',m))&&rename(dir+'/meta.tmp',dir+'/meta.json');}
function load(ctx,id,sid){let c=context(ctx);if(!token(id)||!base(c))return null;let dir=c.root+ROOT+'/'+id,s=lstat(dir);if(s?.type!='directory'||!owner(c,s)||s.perm.group_write||s.perm.other_write)return null;let m=json_file(dir+'/meta.json');return m&&(sid==null||sid_ok(sid)&&m.owner==sid)?{...m,id,dir}:null;}
function stage_valid(c,m){let s=lstat(c.root+m.stage);return s?.type=='file'&&owner(c,s)&&s.nlink==1&&version(s)==m.stage_version;}
function drop(ctx,id,sid){let c=context(ctx),m=load(c,id,sid);if(!m)return false;if(m.kind=='upload'&&m.stage_identity){let s=lstat(c.root+m.stage);if(s?.type=='file'&&owner(c,s)&&s.nlink==1&&identity(s)==m.stage_identity)unlink(c.root+m.stage);}for(let name in ['meta.json','meta.tmp','chunk','result.json'])unlink(m.dir+'/'+name);return !!rmdir(m.dir);}
function records(ctx){let c=context(ctx),out=[];if(!base(c))return out;let d=opendir(c.root+ROOT);if(!d)return out;let name,n=0;while((name=d.read())!=null){if(++n>64)break;if(token(name)){let m=load(c,name,null);if(m)push(out,m);}}d.close();return out;}
function prune(ctx){let c=context(ctx);for(let m in records(c))if(time()-(m.updated??m.created??0)>900)drop(c,m.id,null);}
function create(ctx,sid,meta){let c=context(ctx);if(!sid_ok(sid)||!base(c))return null;prune(c);let entries=records(c),total=0,uploads=0;for(let m in entries)if(m.kind=='upload'){total+=m.size;uploads++;}if(length(entries)>=16||meta.kind=='upload'&&(uploads>=8||total+meta.size>536870912))return null;let dir=mkdtemp(c.root+ROOT+'/transfer-XXXXXX');if(!dir)return null;let id=pop(split(dir,'/')),m={...meta,owner:sid,created:time(),updated:time()};if(!save(c,id,m)){rmdir(dir);return null;}return {...m,id,dir};}
export {owner,sid_ok,token,base,write,json_file,save,load,stage_valid,drop,records,prune,create};
