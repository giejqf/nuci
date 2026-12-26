// SPDX-License-Identifier: Apache-2.0
'use strict';
import {open,lstat,stat,glob,mkdtemp,rename,unlink,rmdir,chmod,realpath} from 'fs';
import {context} from 'nuci.util';
import {start,status as job_status} from 'nuci.job';
import {STATUS} from 'nuci.rpc';
const FLAGS=['browseable','read_only','guest_ok','inherit_owner','hide_dot_files','writeable'];
const MASKS=['create_mask','dir_mask','force_create_mode','force_directory_mode'];
function read(path,max_){let s=lstat(path);if(s?.type!='file'||s.size>max_)return null;let f=open(path,'re');if(!f)return null;let text=f.read(max_+1);f.close();return length(text??'')<=max_?text:null;}
function text(v,max_){return type(v)=='string'&&length(v)<=max_&&!match(v,/[\r\n]/s)&&index(v,'\u0000')<0;}
function account_ok(v){return length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_.-]*$/s)!=null;}
function field_ok(k,v){if(v==null||v=='')return true;if(!text(v,1024))return false;
 if(index(FLAGS,k)>=0)return index(['yes','no'],v)>=0;if(index(MASKS,k)>=0)return match(v,/^0?[0-7]{3}$/s)!=null;
 if(index(['force_root','allow_guest_ipc','allow_legacy_protocols'],k)>=0)return index(['0','1'],v)>=0;
 if(k=='workgroup')return length(v)<=15&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;
 if(k=='description')return length(v)<=128&&!match(v,/[#&\\]/s);
 if(k=='interface'){let parts=split(v,/[[:space:]]+/s);if(length(parts)>32)return false;for(let n in parts)if(length(n)>32||!match(n,/^[A-Za-z0-9_]+$/s))return false;return true;}
 if(k=='name')return length(v)<=64&&trim(v)==v&&!length(filter(['[',']','/','\\',':','='],ch=>index(v,ch)>=0))&&index(['global','ipc$'],lc(v))<0;
 if(k=='path')return substr(v,0,1)=='/'&&index(split(v,'/'),'..')<0&&index(split(v,'/'),'.')<0&&index(v,'[')<0&&index(v,']')<0&&index(v,'\\')<0;
 if(index(['users','write_list','read_list'],k)>=0){let parts=split(v,/[ ,]+/s);if(length(parts)>64)return false;for(let n in parts)if(!account_ok(n))return false;return true;}
 return index(v,'[')<0&&index(v,']')<0;
}
function config(ctx){let c=context(ctx),globals=[],shares=[],errors=[],names={};function bad(id,field){if(length(errors)<64)push(errors,{id,field});}c.uci?.foreach('ksmbd',null,s=>{if(s['.type']=='globals')push(globals,s);if(s['.type']=='share'&&length(shares)<129)push(shares,s);});if(length(globals)!=1)bad('','structure');if(length(shares)>128)bad('','share_limit');
 for(let g in globals)for(let f in ['interface','workgroup','description','allow_guest_ipc','allow_legacy_protocols']){let v=g[f];if(f=='interface'&&type(v)=='array')v=join(' ',v);if(!field_ok(f,v))bad(g['.name'],f);}
 for(let s in shares){for(let f in ['name','path','users','force_root','comment','write_list','read_list','veto_files',...FLAGS,...MASKS])if(!field_ok(f,s[f]))bad(s['.name'],f);for(let f in ['name','path'])if(!s[f])bad(s['.name'],f);let n=lc(s.name??'');if(names[n])bad(s['.name'],'duplicate');names[n]=true;}
 return {globals,shares,errors};
}
function status(ctx){let c=context(ctx),cfg=config(c),running=false,pid=null;for(let n,v in c.ubus?.call('service','list',{name:'ksmbd'})?.ksmbd?.instances??{})if(v.running&&v.command?.[0]=='/usr/sbin/ksmbd.mountd'){running=true;pid=v.pid??null;}let networks=[];c.uci?.foreach('network','interface',s=>{if(length(networks)<128)push(networks,s['.name']);});let accounts=[],raw=read(c.root+'/etc/ksmbd/ksmbdpwd.db',131072)??'';for(let line in split(raw,'\n')){let name=split(line,':')[0];if(account_ok(name)&&length(accounts)<256)push(accounts,name);}let custom=lstat(c.root+'/etc/ksmbd/ksmbd.conf');return {running,pid,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]ksmbd')??[])>0,module_loaded:lstat(c.root+'/sys/module/ksmbd')?.type=='directory',custom:custom!=null&&custom.type!='link',errors:cfg.errors,networks,accounts,shares:map(slice(cfg.shares,0,128),s=>({id:s['.name'],name:s.name??'',path:s.path??'',exists:s.path?stat(c.root+s.path)?.type=='directory':false})),job:job_status(c,'ksmbd')};}
function info(ctx){let c=context(ctx),version=c.run(['/usr/sbin/ksmbd.mountd','-V'])??'',m=match(version,/version[[:space:]]*:[[:space:]]*([^[:space:]]+)/s),module_=c.run(['/sbin/modinfo','ksmbd'])??'';return {version:m?substr(m[1],0,32):'',kernel:trim(read(c.root+'/proc/sys/kernel/osrelease',128)??''),module_version:substr(match(module_,/vermagic:[[:space:]]+([^[:space:]]+)/s)?.[1]??'',0,64),mounts:map(slice(filter(split(read(c.root+'/proc/mounts',65536)??'','\n'),l=>length(split(l,' '))>=3),0,128),line=>{let p=split(line,' ');return {path:replace(replace(p[1],/\\040/gs,' '),/\\011/gs,'\t'),type:p[2]};})};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);if(index(['start','restart'],action)>=0&&length(config(c).errors))return STATUS.INVALID_ARGUMENT;return start(c,'ksmbd',['/etc/init.d/ksmbd',action]);}
function template_get(ctx){let c=context(ctx),value=read(c.root+'/etc/ksmbd/ksmbd.conf.template',16384);if(value==null)return STATUS.NOT_SUPPORTED;return {text:value,revision:b64enc(value)};}
function template_ok(text_){if(type(text_)!='string'||length(text_)>16384||index(text_,'\u0000')>=0||match(replace(text_,/[\r\n\t]/gs,''),/[[:cntrl:]]/s))return false;let lines=filter(map(split(replace(text_,/\r\n/gs,'\n'),'\n'),v=>trim(v)),l=>length(l)&&substr(l,0,1)!='#'&&substr(l,0,1)!=';');if(lc(lines[0]??'')!='[global]')return false;for(let token in ['|NAME|','|DESCRIPTION|','|WORKGROUP|','|INTERFACES|'])if(index(text_,token)<0)return false;return true;}
function template_set(ctx,value,revision){let c=context(ctx),path=c.root+'/etc/ksmbd/ksmbd.conf.template',base=c.root+'/etc/ksmbd',old=template_get(c);if(type(old)!='object'||old.revision!=revision||!template_ok(value)||lstat(base)?.type!='directory'||realpath(base)!=base||lstat(path)?.type!='file')return STATUS.INVALID_ARGUMENT;let dir=mkdtemp(base+'/.nuci-template-XXXXXX');if(!dir)return STATUS.UNKNOWN_ERROR;let tmp=dir+'/content',f=open(tmp,'we',384);if(!f){rmdir(dir);return STATUS.UNKNOWN_ERROR;}let n=f.write(value),closed=f.close();if(n!=length(value)||!closed||!rename(tmp,path)){unlink(tmp);rmdir(dir);return STATUS.UNKNOWN_ERROR;}rmdir(dir);chmod(path,384);return template_get(c);}
export {FLAGS,MASKS,read,text,field_ok,config,status,info,service,template_get,template_ok,template_set};
