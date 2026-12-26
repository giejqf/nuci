// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,stat,mkdir,chmod} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
function path_ok(v){return type(v)=='string'&&length(v)<=240&&match(v,/^\/(root|home|etc|tmp|var)(\/[A-Za-z0-9_@./-]+)?$/s)!=null&&index(split(v,'/'),'..')<0;}
function atsign(v){return type(v)=='string'&&length(v)<=101&&match(v,/^@[A-Za-z0-9_.-]+$/s)!=null;}
function args_parse(value){
 if(value==null||value=='')return [];
 if(type(value)!='string'||length(value)>2048||index(value,'\u0000')>=0||match(value,/[\r\n]/s))return null;
 let parts=split(trim(value),/[[:space:]]+/s),out=[];
 // csshnpd 1.2.3 no longer lists -u and --storage-path, but starts with them: older configurations have them.
 let flags=['-s','--sshpublickey','-h','--hide','-v','--verbose','--require-enrollment-signature','-u','--un-hide'];
 let options=['-k','--key-file','-p','--policy-manager','-S','--sshpublickey-permissions','--permit-open','--ssh-algorithm','--ephemeral-permission','--root-domain','--local-sshd-port','--policy-cache-size','--client-key-check-secs','--storage-path'];
 let ranges={'--local-sshd-port':[1,65535],'--policy-cache-size':[0,64],'--client-key-check-secs':[0,86400]};
 for(let i=0;i<length(parts);i++){
  let p=parts[i];if(index(flags,p)>=0){push(out,p);continue;}
  let eq=index(p,'=');if(eq>=0&&substr(p,0,2)!='--')return null;let key=eq<0?p:substr(p,0,eq),v=eq<0?parts[++i]:substr(p,eq+1);
  if(index(options,key)<0||type(v)!='string'||!length(v)||!match(v,(key=='-S'||key=='--sshpublickey-permissions')?/^[A-Za-z0-9_@.,:/="-]+$/s:/^[A-Za-z0-9_@.,:/=-]+$/s))return null;
  if((key=='-k'||key=='--key-file')&&(!path_ok(v)||substr(v,-7)!='.atKeys'))return null;
  if(key=='--storage-path'&&!path_ok(v))return null;
  if((key=='-p'||key=='--policy-manager')&&!atsign(v))return null;
  let range=ranges[key];if(range&&(!match(v,/^[0-9]{1,5}$/s)||+v<range[0]||+v>range[1]))return null;
  if(key=='--ssh-algorithm'&&index(['ssh-rsa','ssh-ed25519'],v)<0)return null;
  if(key=='--root-domain'){
   let r=replace(v,/^proxy:/s,'');let m=match(r,/^([A-Za-z0-9_.-]+)(:([0-9]{1,5}))?$/s);if(!m||(m[3]&&(+m[3]<1||+m[3]>65535)))return null;
  }
  push(out,key,v);
 }
 return out;
}
function field_ok(k,v){
 if(v==null||v=='')return true;
 if(type(v)!='string'||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(k=='atsign')return atsign(v);
 if(k=='manager'){if(length(v)>2048)return false;for(let x in split(v,','))if(!atsign(x))return false;return true;}
 if(k=='device')return length(v)<=36&&match(v,/^[a-z][a-z0-9_-]*$/s)!=null;
 if(k=='otp')return length(v)>=6&&length(v)<=64&&match(v,/^[A-Za-z0-9]+$/s)!=null;
 if(k=='user')return length(v)<=32&&match(v,/^[a-z_][a-z0-9_-]*$/s)!=null;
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
function find(ctx,name){if(type(name)!='string'||length(name)>64||!match(name,/^[A-Za-z0-9_]+$/s))return null;for(let s in sections(ctx))if(s['.name']==name)return s;return null;}
function enroll(ctx,name){let c=context(ctx),s=find(c,name);if(!s||!enroll_argv(s)||stat(c.root+options(s).key))return STATUS.INVALID_ARGUMENT;return start(c,'csshnpd-enroll',['/usr/libexec/nuci/csshnpd',name]);}
function enroll_run(ctx,name){
 let c=context(ctx),s=find(c,name),argv=s?enroll_argv(s):null;if(!argv)return 2;
 let o=options(s),key=c.root+o.key;if(stat(key))return 2;
 let components=split(key,'/');pop(components);let path=join('/',components),current='';
 for(let part in split(path,'/')){if(!part)continue;current+='/'+part;let st=stat(current);if(st&&st.type!='directory')return 2;if(!st&&!mkdir(current,448))return 1;}
 let rc=c.spawn(argv);if(stat(key))chmod(key,384);return rc;
}
// What the init script starts for a section. It has no reload trigger, so after
// an apply the daemon keeps its old settings until it is restarted.
function command(s){let args=s.args?split(trim(s.args),/[[:space:]]+/s):[];return ['/usr/bin/sshnpd','-a',s.atsign,'-m',s.manager,'-d',s.device,...args];}
function outdated(all,instances){
 let want={};for(let s in all)if(s.enabled!='0'&&s.atsign&&s.manager&&s.device)want[s['.name']]=s;
 for(let name in keys(instances))if(!want[name])return true;
 for(let name,s in want){let i=instances[name],o=options(s);if(!i||join(' ',i.command??[])!=join(' ',command(s))||i.env?.HOME!=o.home||i.env?.USER!=o.user)return true;}
 return false;
}
function status(ctx){
 let c=context(ctx),svc=c.ubus?.call('service','list',{name:'sshnpd'})?.sshnpd,instances=[];
 for(let s in sections(c)){let safe=valid(s),o=options(s),has_keys=safe&&stat(c.root+o.key)?.type=='file';push(instances,{name:s['.name'],atsign:safe?s.atsign:'',device:safe?s.device:'',enabled:s.enabled!='0',running:!!svc?.instances?.[s['.name']]?.running,has_keys,enroll_ready:!!(safe&&s.atsign&&s.device&&s.otp&&!has_keys)});}
 let j=job_status(c,'csshnpd-service'),e=job_status(c,'csshnpd-enroll'),running=length(svc?.instances??{})>0;
 return {instances,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]sshnpd')??[])>0,config_valid:service_valid(c),job:{running:j.running,rc:j.rc},restart_needed:running&&outdated(sections(c),svc.instances),enrollment:{running:e.running,rc:e.rc,section:e.command?pop(split(e.command,' ')):null}};
}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart'],action)>=0&&!service_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'csshnpd-service',['/etc/init.d/sshnpd',action]);}
export {path_ok,args_parse,field_ok,valid,options,service_valid,enroll_argv,enroll,enroll_run,status,service};
