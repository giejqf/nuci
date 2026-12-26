// SPDX-License-Identifier: Apache-2.0
'use strict';
import {lstat,stat,mkdir,mkdtemp,open,readfile,lsdir,unlink,rmdir,chmod,chown} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {roles,name_ok,path_ok} from 'nuci.app.email-spec';
const STORE='/etc/nuci-email-files',LIMIT=32768;
function uid(c){return c.root?lstat(c.root)?.uid:0;}
function daemon_group(ctx){let c=context(ctx);for(let line in split(readfile(c.root+'/etc/group')??'','\n')){let p=split(line,':');if(p[0]=='daemon'&&match(p[2]??'',/^[0-9]+$/s))return +p[2];}return 1;}
function private_dir(c,path){let st=lstat(c.root+path);return st?st.type=='directory'&&st.uid==uid(c)&&!st.perm.group_write&&!st.perm.other_write:!!mkdir(c.root+path,448);}
function write(path,data){let f=open(path,'w',384);if(!f)return false;let n=f.write(data);f.close();return n==length(data);}
function files(ctx){let c=context(ctx);let st=lstat(c.root+STORE);if(st?.type!='directory'||st.uid!=uid(c)||st.perm.group_write||st.perm.other_write)return [];return filter(lsdir(c.root+STORE)??[],n=>match(n,/^file-[A-Za-z0-9]{6}$/s)!=null);}
function metadata(ctx,path,private_){let c=context(ctx);if(!path||path=='<default>')return {present:path=='<default>',private:true,size:null};if(!path_ok(path))return {present:false,private:false,size:null};let st=lstat(c.root+path);return {present:st?.type=='file'||!private_&&st?.type=='directory',private:st!=null&&!st.perm.group_read&&!st.perm.other_read&&!st.perm.group_write&&!st.perm.other_write,size:st?.type=='file'?st.size:null};}
function upload(ctx,section,role,data){if(!name_ok(section)||index(roles,role)<0||type(data)!='string'||length(data)>44000)return STATUS.INVALID_ARGUMENT;let bytes=b64dec(data);if(type(bytes)!='string'||length(bytes)<1||length(bytes)>LIMIT||index(bytes,'\u0000')>=0)return STATUS.INVALID_ARGUMENT;
 if(index(role,'_tls_')>=0){if(index(role,'key')>=0){if(index(bytes,'PRIVATE KEY-----')<0)return STATUS.INVALID_ARGUMENT;}else if(index(bytes,'-----BEGIN CERTIFICATE-----')<0)return STATUS.INVALID_ARGUMENT;}
 else for(let i=0;i<length(bytes);i++){let n=ord(substr(bytes,i,1));if(n!=9&&n!=10&&n!=13&&(n<32||n>126))return STATUS.INVALID_ARGUMENT;}
 let c=context(ctx);if(!private_dir(c,STORE)||length(files(c))>=128)return STATUS.UNKNOWN_ERROR;if(!chmod(c.root+STORE,456)||!c.root&&!chown(c.root+STORE,0,daemon_group(c)))return STATUS.UNKNOWN_ERROR;let dir=mkdtemp(c.root+STORE+'/file-XXXXXX');if(!dir)return STATUS.UNKNOWN_ERROR;if(!write(dir+'/data',bytes)||!write(dir+'/meta.json',sprintf('%J',{section,role,created:time()}))){unlink(dir+'/data');unlink(dir+'/meta.json');rmdir(dir);return STATUS.UNKNOWN_ERROR;}// Trust anchors are public certificates read after the native daemon drops privilege.
 if(match(role,/_tls_verify$/s)){if(!chmod(dir,456)||!chmod(dir+'/data',416)||!c.root&&(!chown(dir,0,daemon_group(c))||!chown(dir+'/data',0,daemon_group(c)))){unlink(dir+'/data');unlink(dir+'/meta.json');rmdir(dir);return STATUS.UNKNOWN_ERROR;}}return {path:substr(dir,length(c.root))+'/data',size:length(bytes)};
}
function prune_files(ctx){let c=context(ctx),refs='';c.uci?.foreach('emailrelay','emailrelay',s=>{refs+=sprintf('%J',s);});let removed=0;
 for(let name in files(c)){let dir=c.root+STORE+'/'+name,st=lstat(dir);if(st?.type!='directory'||st.uid!=uid(c)||st.perm.group_write||st.perm.other_write)continue;let file=STORE+'/'+name+'/data',meta=null;try{meta=json(readfile(dir+'/meta.json'));}catch(e){}if(type(meta?.created)!='int'||time()-meta.created<180||index(refs,file)>=0)continue;let entries=lsdir(dir)??[];if(length(entries)!=2||index(entries,'data')<0||index(entries,'meta.json')<0)continue;let content=lstat(dir+'/data');if(content?.type!='file'||content.uid!=uid(c))continue;unlink(dir+'/data');unlink(dir+'/meta.json');if(rmdir(dir))removed++;}
 return {removed};
}
export {STORE,LIMIT,uid,daemon_group,private_dir,write,files,metadata,upload,prune_files};
