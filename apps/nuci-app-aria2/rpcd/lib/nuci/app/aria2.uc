// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lstat,stat,open,realpath} from 'fs';
import {context} from 'nuci.util';
import {start,status as job_status} from 'nuci.job';
import {STATUS} from 'nuci.rpc';
import {FIELDS} from 'nuci.app.aria2_schema';
const ACTIONS=['start','stop','restart','enable','disable'];
function name_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function one_line(v,limit){return type(v)=='string'&&length(v)<=limit&&index(v,'\u0000')<0&&!match(v,/[[:cntrl:]]/s);}
function path_ok(v){return one_line(v,1024)&&substr(v,0,1)=='/'&&index(split(v,'/'),'..')<0&&index(split(v,'/'),'.')<0;}
function config_dir_ok(v){
 if(!path_ok(v))return false;
 let parts=filter(split(v,'/'),s=>length(s));let path='/'+join('/',parts);
 return length(parts)>=2&&index(['/etc/config','/etc/init.d','/etc/ssl','/etc/rc.d','/var/etc','/var/run','/var/log','/var/lib','/var/spool','/tmp/etc','/tmp/run','/tmp/log','/usr/bin','/usr/sbin','/usr/lib','/usr/share','/www/nuci'],path)<0;
}
function on(v){return index(['1','true','yes','on','enabled'],v)>=0;}
function ports_ok(v){
 if(!one_line(v,128)||!length(v))return false;
 for(let p in split(v,',')){let m=match(p,/^([0-9]{1,5})(-([0-9]{1,5}))?$/s);if(!m||+m[1]<1||+m[1]>65535||(m[3]&&(+m[3]<+m[1]||+m[3]>65535)))return false;}return true;
}
function value_ok(f,v){
 if(v==null||v=='')return true;
 if(f.kind=='list'){
  if(type(v)=='string')v=[v];if(type(v)!='array'||length(v)>128)return false;
  for(let item in v){
   if(!one_line(item,8192))return false;if(!length(item))continue;
   if(f.key=='header'&&!match(item,/^[A-Za-z0-9!#$%&'*+.^_`|~-]+:\s*.+$/s))return false;
   if(f.key=='extra_settings'&&!match(item,/^[a-z][a-z0-9-]*=.*/s))return false;
   if(f.key=='bt_tracker'&&!match(item,/^(https?|udp|wss?):\/\/[^[:space:]]+$/s))return false;
  }return true;
 }
 if(!one_line(v,4096))return false;
 // The init script runs `echo $value`: -e would write a typed \n as a line break.
 if(f.kind=='text'&&match(v,/^-/s))return false;
 if(f.kind=='enum'){
  if(join(',',f.choices)=='0,1')return index(['0','1','true','false','yes','no','on','off','enabled','disabled'],v)>=0;
  return index(f.choices,v)>=0;
 }
 if(f.kind=='path')return f.key=='config_dir'?config_dir_ok(v):f.key=='log'?path_ok(v)&&match(v,/\/(aria2|aria2c)[A-Za-z0-9_.-]*\.log$/s)!=null:path_ok(v);
 if(f.kind=='integer')return match(v,/^[0-9]+$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='decimal')return match(v,/^[0-9]+(\.[0-9]+)?$/s)!=null&&+v<=1000000000;
 if(f.kind=='size')return match(v,/^[0-9]+[KkMmGg]?$/s)!=null;
 if(f.kind=='ports')return ports_ok(v);
 if(f.key=='user')return length(v)<=32&&match(v,/^[a-z_][a-z0-9_-]*$/s)!=null;
 return true;
}
function sections(ctx){let rows=[];context(ctx).uci?.foreach('aria2','aria2',s=>push(rows,s));return rows;}
function config_path(ctx,path){
 let probe=context(ctx).root+'/'+join('/',filter(split(path,'/'),s=>length(s)));let suffix=[];
 while(length(probe)){
  let resolved=realpath(probe);if(resolved!=null)return replace(resolved,/\/$/s,'')+(length(suffix)?'/'+join('/',suffix):'');
  let parts=split(probe,'/');let last=pop(parts);unshift(suffix,last);probe=join('/',parts);if(!length(probe))probe='/';
  if(probe=='/'){let base=realpath('/');return base+join('/',suffix);}
 }
 return path;
}
function overlaps(a,b){return a==b||substr(a,0,length(b)+1)==b+'/'||substr(b,0,length(a)+1)==a+'/';}
function config_valid(ctx){
 let c=context(ctx);let rows=sections(c);let ports=[];let directories=[];if(length(rows)>32)return false;
 for(let s in rows){
  if(!name_ok(s['.name']))return false;
  let bytes=0;
  for(let f in FIELDS){let v=s[f.key];if(!value_ok(f,v))return false;bytes+=length(f.key)+4;if(type(v)=='array'){for(let x in v)bytes+=length(x);}else if(type(v)=='string')bytes+=length(v);}
  if(bytes>32768)return false;
  if(!on(s.enabled))continue;
  let extras=s.extra_settings??[];if(type(extras)=='string')extras=[extras];
  for(let key in ['enable_dht','enable_dht6'])if(s[key]=='false'){
   let flag=null;let option=replace(key,'_','-')+'=';
   for(let line in extras)if(substr(line,0,length(option))==option)flag=substr(line,length(option));
   if(flag!='false')return false;
  }
  if(!path_ok(s.dir)||stat(c.root+s.dir)?.type!='directory')return false;
  let directory=config_path(c,s.config_dir||'/var/etc/aria2');let logical=length(c.root)&&substr(directory,0,length(c.root))==c.root?substr(directory,length(c.root)):directory;if(!config_dir_ok(logical))return false;for(let d in directories)if(overlaps(d,directory))return false;push(directories,directory);
  let port=+(s.rpc_listen_port||'6800');if(index(ports,port)>=0)return false;push(ports,port);
  if(s.rpc_auth_method=='token'&&!length(s.rpc_secret??''))return false;
  if(s.rpc_auth_method=='user_pass'&&!length(s.rpc_user??''))return false;
  if(s.rpc_secure=='true'&&!length(s.rpc_certificate??''))return false;
  for(let k in ['ca_certificate','certificate','private_key','rpc_certificate','rpc_private_key'])if(s[k]&&stat(c.root+s[k])?.type!='file')return false;
 }
 return true;
}
function redact_output(ctx,text,limit){
 let truncated=false;
 function bounded(v){if(length(v)<=limit)return v;truncated=true;let lines=split(substr(v,0,limit),'\n');pop(lines);return length(lines)?join('\n',lines)+'\n':'';}
 text=bounded(text);
 // Structural redaction comes first: short secrets must not break URI/header detection.
 let lines=[];
 for(let line in split(text,'\n')){
  if(index(lc(line),'authorization:')>=0||match(line,/(GET|POST|PUT|HEAD|DELETE|OPTIONS|PATCH|CONNECT|TRACE)[[:space:]]+[^[:space:]]+[[:space:]]+HTTP\/[0-9]/s))line='<redacted>';
  push(lines,line);
 }
 text=bounded(replace(join('\n',lines),/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^[:space:]]+/gs,'<redacted>'));
 text=bounded(replace(text,/[Mm][Aa][Gg][Nn][Ee][Tt]:[^[:space:]]+/gs,'<redacted>'));
 text=bounded(replace(text,/token:[^[:space:]]+/gs,'token:<redacted>'));
 // Also hide relative request targets found in other debug messages.
 lines=[];for(let line in split(text,'\n'))push(lines,index(line,'?')>=0&&index(line,'/')>=0?'<redacted>':line);text=bounded(join('\n',lines));
 for(let s in sections(ctx)){
  for(let k in ['rpc_secret','rpc_passwd','all_proxy_passwd','all_proxy'])if(type(s[k])=='string'&&length(s[k]))text=bounded(replace(text,s[k],'<redacted>'));
  let headers=s.header??[];if(type(headers)=='string')headers=[headers];for(let h in headers)if(type(h)=='string'&&length(h))text=bounded(replace(text,h,'<redacted>'));
  let extras=s.extra_settings??[];if(type(extras)=='string')extras=[extras];
  for(let line in extras){let m=match(line,/^([a-z][a-z0-9-]*)=(.+)$/s);if(m&&match(m[1],/(passwd|password|secret|token|header)/s))text=bounded(replace(text,m[2],'<redacted>'));}
 }
 return {text,truncated};
}
function redact_log(ctx,text){return redact_output(ctx,text,65536).text;}
function sanitized_job(ctx,j){if(type(j)!='object'||j.log==null)return j;let text=j.log;if(length(text)>=8192){let n=index(text,'\n');text=n>=0?substr(text,n+1):'';}return {...j,log:redact_output(ctx,text,8192).text};}
function status(ctx){
 let c=context(ctx);let svc=c.ubus?.call('service','list',{name:'aria2'})?.aria2;let instances=[];let truncated=false;
 for(let s in sections(c)){
  if(!name_ok(s['.name'])||length(instances)>=32){truncated=true;continue;}
  let running=!!svc?.instances?.['aria2.'+s['.name']]?.running;
  push(instances,{name:s['.name'],running,configured_enabled:on(s.enabled),directory_exists:path_ok(s.dir)&&stat(c.root+s.dir)?.type=='directory',rpc_port:s.rpc_listen_port||'6800',rpc_secure:s.rpc_secure=='true'&&!!s.rpc_certificate});
 }
 return {instances,truncated,enabled:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]aria2')??[])>0,config_valid:config_valid(c),job:sanitized_job(c,job_status(c,'aria2'))};
}
function service(ctx,action){
 if(type(action)!='string'||index(ACTIONS,action)<0)return STATUS.INVALID_ARGUMENT;
 if(index(['start','restart'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;
 return sanitized_job(ctx,start(ctx,'aria2',['/etc/init.d/aria2',action]));
}
function read_bounded(path,tail){
 let st=lstat(path);if(!st)return {exists:false,text:'',truncated:false};if(st.type!='file')return STATUS.PERMISSION_DENIED;
 let f=open(path,'r');if(!f)return STATUS.UNKNOWN_ERROR;
 if(tail&&!f.seek(max(0,st.size-65536))){f.close();return STATUS.UNKNOWN_ERROR;}
 let text=f.read(65536)??'';f.close();if(!tail&&st.size>65536){let lines=split(text,'\n');pop(lines);text=length(lines)?join('\n',lines)+'\n':'';}if(tail&&st.size>65536){let newline=index(text,'\n');text=newline>=0?substr(text,newline+1):'';}return {exists:true,text,truncated:st.size>65536};
}
function redact_file(text){
 let public_keys=[];for(let f in FIELDS)if(!f.secret&&index(['all_proxy','header','bt_tracker','extra_settings'],f.key)<0)push(public_keys,replace(f.key,'_','-'));
 push(public_keys,'enable-rpc','rpc-listen-all','rpc-allow-origin-all','quiet','continue','input-file','save-session','dht-file-path','dht-file-path6');
 let lines=[];for(let line in split(text,'\n')){
  let s=trim(line);if(!length(s)||substr(s,0,1)=='#')continue;
  let m=match(s,/^([a-z][a-z0-9-]*)=(.*)$/s);
  push(lines,m?m[1]+'='+(index(public_keys,m[1])>=0?m[2]:'<redacted>'):'<redacted>');
 }
 return length(lines)?join('\n',lines)+'\n':'';
}
function report(ctx,instance,kind){
 if(type(kind)!='string'||index(['system','config','session','log'],kind)<0)return STATUS.INVALID_ARGUMENT;
 let c=context(ctx);
 if(kind=='system'){let text=c.run(['/sbin/logread','-e','aria2'])??'';let truncated=length(text)>65536;if(truncated){text=substr(text,-65536);let n=index(text,'\n');text=n>=0?substr(text,n+1):'';}let safe=redact_output(c,text,65536);return {exists:true,text:safe.text,truncated:truncated||safe.truncated,redacted:true};}
 if(!name_ok(instance))return STATUS.INVALID_ARGUMENT;
 let found=null;for(let s in sections(c))if(s['.name']==instance)found=s;if(!found)return STATUS.NOT_FOUND;
 let path;
 if(kind=='log'){
  path=found.log||'/var/log/aria2.log';
  if(!path_ok(path)||!match(path,/\/(aria2|aria2c)[A-Za-z0-9_.-]*\.log$/s))return STATUS.PERMISSION_DENIED;
 }else{
  let dir=found.config_dir||'/var/etc/aria2';if(!path_ok(dir))return STATUS.INVALID_ARGUMENT;
  path=replace(dir,/\/$/s,'')+'/aria2.'+(kind=='config'?'conf.':'session.')+instance;
 }
 let r=read_bounded(c.root+path,kind=='log');if(type(r)=='int')return r;
 let safe=redact_output(c,kind=='log'?r.text:redact_file(r.text),65536);return {...r,text:safe.text,truncated:r.truncated||safe.truncated,redacted:true};
}
export {config_dir_ok,config_path,overlaps,name_ok,one_line,path_ok,ports_ok,value_ok,config_valid,status,service,redact_file,redact_log,report};
