// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,stat,mkdir,chmod} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
function path_ok(v){return type(v)=='string'&&length(v)<=240&&match(v,/^\/(root|home|etc|tmp|var)(\/[A-Za-z0-9_@./-]+)?$/)!=null&&index(split(v,'/'),'..')<0;}
function atsign(v){return type(v)=='string'&&match(v,/^@[A-Za-z0-9_.-]{1,100}$/)!=null;}
function args_parse(value){
 if(value==null||value=='')return [];
 if(type(value)!='string'||length(value)>2048||index(value,'\u0000')>=0||match(value,/[\r\n]/))return null;
 let parts=split(trim(value),/[[:space:]]+/),out=[];
 let flags=['-s','--sshpublickey','-h','--hide','-v','--verbose','-u','--un-hide'];
 let options=['-k','--key-file','-p','--policy-manager','--permit-open','--ssh-algorithm','--ephemeral-permission','--root-domain','--local-sshd-port','--storage-path'];
 for(let i=0;i<length(parts);i++){
  let p=parts[i];if(index(flags,p)>=0){push(out,p);continue;}
  let eq=index(p,'=');if(eq>=0&&substr(p,0,2)!='--')return null;let key=eq<0?p:substr(p,0,eq),v=eq<0?parts[++i]:substr(p,eq+1);
  if(index(options,key)<0||type(v)!='string'||!length(v)||!match(v,/^[A-Za-z0-9_@.,:/=-]+$/))return null;
  if((key=='-k'||key=='--key-file')&&(!path_ok(v)||substr(v,-7)!='.atKeys'))return null;
  if(key=='--storage-path'&&!path_ok(v))return null;
  if((key=='-p'||key=='--policy-manager')&&!atsign(v))return null;
  if(key=='--local-sshd-port'&&(!match(v,/^[0-9]+$/)||+v<1||+v>65535))return null;
  if(key=='--ssh-algorithm'&&index(['ssh-rsa','ssh-ed25519'],v)<0)return null;
  if(key=='--root-domain'){
   let r=replace(v,/^proxy:/,'');let m=match(r,/^([A-Za-z0-9_.-]+)(:([0-9]{1,5}))?$/);if(!m||(m[3]&&(+m[3]<1||+m[3]>65535)))return null;
  }
  push(out,key,v);
 }
 return out;
}
function field_ok(k,v){
 if(v==null||v=='')return true;
 if(type(v)!='string'||index(v,'\u0000')>=0||match(v,/[\r\n]/))return false;
 if(k=='atsign')return atsign(v);
 if(k=='manager'){if(length(v)>2048)return false;for(let x in split(v,','))if(!atsign(x))return false;return true;}
 if(k=='device')return match(v,/^[a-z][a-z0-9_-]{0,35}$/)!=null;
 if(k=='otp')return match(v,/^[A-Za-z0-9]{6}$/)!=null;
 if(k=='user')return match(v,/^[a-z_][a-z0-9_-]{0,31}$/)!=null;
 if(k=='home'||k=='pidfile')return path_ok(v);
 if(k=='enabled')return v=='0'||v=='1';
 if(k=='args')return args_parse(v)!=null;
 return true;
}
function valid(s){if(!s)return false;for(let k in ['atsign','manager','device','otp','enabled','user','home','pidfile','args'])if(!field_ok(k,s[k]))return false;return true;}
function options(s){
 let user=s.user||'root',home=s.home||(user=='root'?'/root':'/home/'+user),key=home+'/.atsign/keys/'+s.atsign+'_key.atKeys',root='root.atsign.org:64',args=args_parse(s.args);
 for(let i=0;i<length(args??[]);i++){if(index(['-k','--key-file'],args[i])>=0)key=args[++i];else if(args[i]=='--root-domain')root=args[++i];}
 return {user,home,key,root};
}
function sections(ctx){let out=[];context(ctx).uci?.foreach('sshnpd','sshnpd',s=>push(out,s));return out;}
function service_valid(ctx){for(let s in sections(ctx))if(s.enabled!='0'&&(!valid(s)||!s.atsign||!s.manager||!s.device))return false;return true;}
function enroll_argv(s){if(!valid(s)||!s.atsign||!s.device||!s.otp)return null;let o=options(s);return ['/usr/bin/timeout','180','/usr/bin/at_activate','enroll','-a',s.atsign,'-s',s.otp,'-p','noports','-k',o.key,'-d',s.device,'-n','sshnp:rw,sshrvd:rw','-r',o.root];}
function find(ctx,name){if(type(name)!='string'||!match(name,/^[A-Za-z0-9_]{1,64}$/))return null;for(let s in sections(ctx))if(s['.name']==name)return s;return null;}
function enroll(ctx,name){let c=context(ctx),s=find(c,name);if(!s||!enroll_argv(s)||stat(c.root+options(s).key))return STATUS.INVALID_ARGUMENT;return start(c,'csshnpd-enroll',['/usr/libexec/nuci/csshnpd',name]);}
function enroll_run(ctx,name){
 let c=context(ctx),s=find(c,name),argv=s?enroll_argv(s):null;if(!argv)return 2;
 let o=options(s),key=c.root+o.key;if(stat(key))return 2;
 let components=split(key,'/');pop(components);let path=join('/',components),current='';
 for(let part in split(path,'/')){if(!part)continue;current+='/'+part;let st=stat(current);if(st&&st.type!='directory')return 2;if(!st&&!mkdir(current,448))return 1;}
 let rc=c.spawn(argv);if(stat(key))chmod(key,384);return rc;
}
function status(ctx){
 let c=context(ctx),svc=c.ubus?.call('service','list',{name:'sshnpd'})?.sshnpd,instances=[];
 for(let s in sections(c)){let safe=valid(s),o=options(s),has_keys=safe&&stat(c.root+o.key)?.type=='file';push(instances,{name:s['.name'],atsign:safe?s.atsign:'',device:safe?s.device:'',enabled:s.enabled!='0',running:!!svc?.instances?.[s['.name']]?.running,has_keys,enroll_ready:!!(safe&&s.atsign&&s.device&&s.otp&&!has_keys)});}
 let j=job_status(c,'csshnpd-service'),e=job_status(c,'csshnpd-enroll');
 return {instances,boot:length(glob(c.root+'/etc/rc.d/S*sshnpd')??[])>0,config_valid:service_valid(c),job:{running:j.running,rc:j.rc},enrollment:{running:e.running,rc:e.rc}};
}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart'],action)>=0&&!service_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'csshnpd-service',['/etc/init.d/sshnpd',action]);}
export {path_ok,args_parse,field_ok,valid,options,service_valid,enroll_argv,enroll,enroll_run,status,service};
