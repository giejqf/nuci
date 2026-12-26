// SPDX-License-Identifier: Apache-2.0
'use strict';
import { glob, lsdir, open, lstat, stat, mkdir, mkdtemp, writefile, chmod, rename, unlink, rmdir } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';
const MAX_TEXT=32768;
const ACTIONS=['start','stop','restart','enable','disable'];
const INIT='/etc/init.d/nuci-antiblock';
// The stock service that the adapter above sources.
const BACKEND='/etc/init.d/antiblock';
// Compiled once: a list has thousands of names.
const LABEL=/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/s;
function enabled(v,fallback){
 if(index(['1','true','on','yes','enabled'],v)>=0)return true;
 if(index(['0','false','off','no','disabled'],v)>=0)return false;
 return fallback;
}
function lan_address(ctx){
 let c=context(ctx);let values=c.uci?.get('network','lan','ipaddr');
 if(type(values)!='array')values=[values];
 for(let v in values){
  if(type(v)!='string')continue;
  let address=split(v,'/')[0];let m=match(address,/^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$/s);
  if(!m)continue;
  let octets=[];for(let i=1;i<5;i++){if(+m[i]>255)break;push(octets,+m[i]);}
  if(length(octets)==4&&join('.',octets)!='0.0.0.0')return join('.',octets);
 }
 return null;
}
function name_ok(v){return type(v)=='string' && length(v)<=64 && match(v,/^[A-Za-z0-9][A-Za-z0-9_.-]*\.txt$/s)!=null;}
function device_ok(v){return type(v)=='string' && v!='lo' && length(v)<=15 && match(v,/^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/s)!=null;}
function subnet_ok(v){
 if(type(v)!='string')return false;
 let m=match(v,/^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\/([0-9]{1,2})$/s);
 if(!m||+m[5]<1||+m[5]>32)return false;
 for(let i=1;i<5;i++)if(+m[i]>255)return false;
 return true;
}
function source_ok(v){
 if(type(v)!='string'||!length(v)||length(v)>1024||index(v,'\u0000')>=0||match(v,/\s/s))return false;
 if(substr(v,0,1)=='/')return length(v)>1&&substr(v,-1)!='/'&&index(split(v,'/'),'..')<0&&index(split(v,'/'),'.')<0;
 return match(v,/^https?:\/\/[^\/@]+(\/.*)?$/s)!=null;
}
function domains_text(text){
 if(type(text)!='string'||length(text)>MAX_TEXT||index(text,'\u0000')>=0)return null;
 let out=[];
 for(let line in split(text,'\n')){
  let s=lc(trim(line));if(!length(s))continue;
  if(length(s)>253)return null;
  for(let label in split(s,'.'))if(length(label)>63||!match(label,LABEL))return null;
  push(out,s);
 }
 return length(out)?join('\n',out)+'\n':'';
}
function safe_directory(c,path,create){
 let p=c.root+path;let s=lstat(p);
 if(!s&&create){if(!mkdir(p,448))return false;s=lstat(p);}
 return s?.type=='directory' && s.uid==(stat('/proc/self')?.uid??0) && !(s.mode&18);
}
function tail_file(path,limit){
 if(lstat(path)?.type!='file')return {exists:false,text:'',truncated:false};
 let f=open(path,'r');if(!f)return STATUS.UNKNOWN_ERROR;
 if(!f.seek(0,2)){f.close();return STATUS.UNKNOWN_ERROR;}
 let n=f.tell();if(n==null){f.close();return STATUS.UNKNOWN_ERROR;}
 f.seek(max(0,n-limit));let text=f.read(limit)??'';f.close();
 return {exists:true,text,truncated:n>limit};
}
function report(ctx,kind){
 if(index(['log','statistics'],kind)<0)return STATUS.INVALID_ARGUMENT;
 let c=context(ctx);
 if(lstat(c.root+'/tmp/antiblock') && !safe_directory(c,'/tmp/antiblock',false))return STATUS.PERMISSION_DENIED;
 return tail_file(c.root+'/tmp/antiblock/'+(kind=='log'?'log.txt':'stat.txt'),65536);
}
function parse_statistics(text){
 let processed=match(text??'',/DNS packets processed:\s*([0-9]+)/s);
 let errors=match(text??'',/DNS parsing errors\s*:\s*([0-9]+)/s);
 let counts=[];
 for(let line in split(text??'','\n')){let m=match(line,/^\s*Route ([0-9]+)\s*:\s*([0-9]+)/s);if(m&&+m[1]>=1&&+m[1]<=32)counts[+m[1]-1]=+m[2];}
 return {processed:processed?+processed[1]:null,errors:errors?+errors[1]:null,routes:counts};
}
function route_rows(ctx,devices){
 let c=context(ctx);let f=open(c.root+'/proc/net/route','r');let rows=[];let seen=[];let scanned=0;let truncated=false;
 if(!f)return {rows,truncated};
 for(let line=f.read('line');line!=null;line=f.read('line')){
  if(++scanned>8192){truncated=true;break;}
  let p=match(line,/^(\S+)\s+([0-9A-Fa-f]{8})\s+([0-9A-Fa-f]{8})\s+\S+\s+\S+\s+\S+\s+\S+\s+([0-9A-Fa-f]{8})\s/s);
  if(!p||index(devices,p[1])<0||uc(p[4])!='FFFFFFFF')continue;
  let octets=[];for(let i=6;i>=0;i-=2)push(octets,int(substr(p[2],i,2),16));
  let address=join('.',octets);let key=p[1]+'-'+address;if(index(seen,key)>=0)continue;
  if(length(rows)>=512){truncated=true;break;}
  push(seen,key);push(rows,{device:p[1],address});
 }
 f.close();return {rows,truncated};
}
function status(ctx){
 let c=context(ctx);let svc=c.ubus?.call('service','list',{name:'nuci-antiblock'})?.['nuci-antiblock'];let running=false;
 for(let n,i in svc?.instances??{})if(i.running)running=true;
 let selected=[];c.uci?.foreach('antiblock','route',s=>{if(enabled(s.enabled,true)&&device_ok(s.gateway)&&index(selected,s.gateway)<0)push(selected,s.gateway);});
 let r=report(c,'statistics');
 return {installed:stat(c.root+BACKEND)!=null,running,enabled:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]nuci-antiblock')??[])>0,job:job_status(c,'antiblock'),listen:lan_address(c),
 devices:sort(filter(lsdir(c.root+'/sys/class/net')??[],device_ok)),
 log_enabled:enabled(c.uci?.get('antiblock','config','log'),false),stat_enabled:enabled(c.uci?.get('antiblock','config','stat'),false),
 statistics:parse_statistics(type(r)=='object'?r.text:''),host_routes:route_rows(c,selected)};
}
function config_valid(ctx){
 let c=context(ctx);
 if(enabled(c.uci?.get('antiblock','config','enabled'),false)){
  if(lan_address(c)==null)return false;
  let routes=[];c.uci.foreach('antiblock','route',s=>{if(enabled(s.enabled,true))push(routes,s);});
  if(!length(routes)||length(routes)>32)return false;
  for(let r in routes)if(!device_ok(r.gateway)||!source_ok(r.domains_path))return false;
  let blacklist=c.uci.get('antiblock','config','blacklist')??[];
  if(type(blacklist)=='string')blacklist=length(blacklist)?[blacklist]:[];
  if(type(blacklist)!='array'||length(blacklist)>122)return false;
  for(let b in blacklist)if(!subnet_ok(b))return false;
 }
 return true;
}
function service(ctx,action){
 if(type(action)!='string'||index(ACTIONS,action)<0)return STATUS.INVALID_ARGUMENT;
 let c=context(ctx);
 if(!stat(c.root+BACKEND))return STATUS.NOT_FOUND;
 if(index(['start','restart'],action)>=0&&!config_valid(c))return STATUS.INVALID_ARGUMENT;
 return start(c,'antiblock',[INIT,action]);
}
function domains(ctx,name){
 if(!name_ok(name))return STATUS.INVALID_ARGUMENT;
 let c=context(ctx);let base=c.root+'/etc/antiblock';
 if(lstat(base)&&!safe_directory(c,'/etc/antiblock',false))return STATUS.PERMISSION_DENIED;
 let p=base+'/'+name;let s=lstat(p);
 if(!s)return {exists:false,text:'',count:0,truncated:false};
 if(s.type!='file')return STATUS.PERMISSION_DENIED;
 let f=open(p,'r');if(!f)return STATUS.UNKNOWN_ERROR;let text=f.read(MAX_TEXT)??'';f.close();
 return {exists:true,text,count:s.size>MAX_TEXT?null:length(filter(split(text,'\n'),s=>length(trim(s)))),truncated:s.size>MAX_TEXT};
}
function write_domains(ctx,name,text){
 if(!name_ok(name))return STATUS.INVALID_ARGUMENT;
 let normalized=domains_text(text);if(normalized==null||length(normalized)>MAX_TEXT)return STATUS.INVALID_ARGUMENT;
 let c=context(ctx);if(!safe_directory(c,'/etc/antiblock',true))return STATUS.PERMISSION_DENIED;
 let base=c.root+'/etc/antiblock';let path=base+'/'+name;let s=lstat(path);
 if(s&&s.type!='file')return STATUS.PERMISSION_DENIED;
 let tmp=mkdtemp(base+'/.nuci-XXXXXX');if(!tmp)return STATUS.UNKNOWN_ERROR;
 let file=tmp+'/domains';let ok=writefile(file,normalized)!=null&&chmod(file,420)&&rename(file,path);
 if(!ok)unlink(file);rmdir(tmp);
 return ok?domains(c,name):STATUS.UNKNOWN_ERROR;
}
export { config_valid, lan_address, name_ok, device_ok, subnet_ok, source_ok, domains_text, parse_statistics, route_rows, status, service, report, domains, write_domains };
