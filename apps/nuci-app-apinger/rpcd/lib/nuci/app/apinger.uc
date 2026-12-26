// SPDX-License-Identifier: Apache-2.0
'use strict';
import { glob, lstat, open } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';
function name_ok(s){return type(s)=='string'&&length(s)<=32&&match(s,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function ipv4(s){
 let p=split(s,'.');if(length(p)!=4)return false;
 for(let n in p)if(!match(n,/^(0|[1-9][0-9]{0,2})$/s)||+n>255)return false;return true;
}
function address_ok(s){
 if(type(s)!='string'||!length(s)||length(s)>45)return false;
 if(index(s,':')<0)return ipv4(s);
 if(!match(s,/^[0-9A-Fa-f:.]+$/s))return false;
 let halves=split(s,'::');if(length(halves)>2)return false;
 let groups=[];for(let h in halves)if(length(h))for(let g in split(h,':'))push(groups,g);
 let count=0;
 for(let i=0;i<length(groups);i++){
  let g=groups[i];if(index(g,'.')>=0){if(i!=length(groups)-1||!ipv4(g))return false;count+=2;}
  else{if(!match(g,/^[0-9A-Fa-f]{1,4}$/s))return false;count++;}
 }
 return length(halves)==2?count<8:count==8;
}
function uint_ok(v,min,max){return type(v)=='string'&&match(v,/^[0-9]+$/s)!=null&&+v>=min&&+v<=max;}
function optional(v,min,max){return v==null||v==''||uint_ok(v,min,max);}
function configs(ctx){let c=context(ctx);let rows=[];for(let t in ['interface','target','alarm_down','alarm_delay','alarm_loss'])c.uci?.foreach('apinger',t,s=>push(rows,s));return rows;}
function config_valid(ctx){
 let rows=configs(ctx);if(length(rows)>512)return false;
 let interfaces=[];let alarms={alarm_down:['down'],alarm_delay:['delay'],alarm_loss:['loss']};let names=[];
 for(let s in rows){
  if(!name_ok(s['.name'])||index(names,s['.name'])>=0)return false;push(names,s['.name']);
  let t=s['.type'];
  if(t=='interface'){
   push(interfaces,s['.name']);
   if(!optional(s.status_interval,1,3600)||!optional(s.rrd_interval,1,3600))return false;
  }else if(t=='target'){
   if(!address_ok(s.address)||!name_ok(s.interface??'wan')||!optional(s.probe_interval,1,86400))return false;
   for(let k in ['avg_delay_samples','avg_loss_samples','avg_loss_delay_samples'])if(!optional(s[k],1,10000))return false;
  }else{
   if(index(['down','delay','loss'],s['.name'])>=0)return false;
   push(alarms[t],s['.name']);
   if(t=='alarm_down'&&!uint_ok(s.time??'5',1,86400))return false;
   if(t=='alarm_delay'&&(!uint_ok(s.delay_low,0,600000)||!uint_ok(s.delay_high,1,600000)||+s.delay_low>=+s.delay_high))return false;
   if(t=='alarm_loss'&&(!uint_ok(s.percent_low,0,99)||!uint_ok(s.percent_high,1,100)||+s.percent_low>=+s.percent_high))return false;
  }
 }
 for(let s in rows)if(s['.type']=='target'){
  if(index(interfaces,s.interface??'wan')<0)return false;
  for(let t in ['alarm_down','alarm_delay','alarm_loss'])if(s[t]&&index(alarms[t],s[t])<0)return false;
 }
 return true;
}
function bounded(path,limit){
 let s=lstat(path);if(s?.type!='file')return {text:'',exists:false,truncated:false};
 let f=open(path,'r');if(!f)return {text:'',exists:false,truncated:false};let text=f.read(limit)??'';f.close();return {text,exists:true,truncated:s.size>limit};
}
function decimal(s,suffix){
 if(type(s)!='string')return null;let v=suffix?replace(s,suffix,''):s;
 if(!match(v,/^[0-9]+(\.[0-9]+)?$/s))return null;return +v;
}
function parse_status(text,instance){
 let rows=[];let seen=[];
 for(let line in split(text,'\n')){
  let p=split(trim(line),'|');if(length(p)!=9||!address_ok(p[0])||!name_ok(p[2]))continue;
  if(!uint_ok(p[3],0,4294967295)||!uint_ok(p[4],0,4294967295)||!uint_ok(p[5],0,4294967295))continue;
  if(index(seen,p[2])>=0)continue;push(seen,p[2]);
  push(rows,{instance,target:p[2],address:p[0],source:p[1],sent:+p[3],received:+p[4],timestamp:+p[5],latency:decimal(p[6],/ms$/s),loss:decimal(p[7],/%$/s),alarms:p[8]=='none'?[]:filter(split(p[8],','),v=>length(trim(v)))});
  if(length(rows)>=256)break;
 }
 return rows;
}
// The start script passes a static address of the interface on as it is
// saved: apinger refuses "192.168.1.1/24" (the usual form since 25.12), a list
// or several addresses, and then ignores the target.
function unusable(c){
 let out=[];let saved={};
 c.uci?.foreach('network','interface',s=>{saved[s['.name']]=s;});
 c.uci?.foreach('apinger','target',s=>{
  let name=s.interface??'wan';if(!name_ok(s['.name'])||!address_ok(s.address)||length(out)>=64)return;
  let v=saved[name]?.[index(s.address,':')>=0?'ip6addr':'ipaddr'];let address=type(v)=='array'?join(' ',v):v;
  if(address&&!address_ok(address))push(out,{target:s['.name'],interface:name,address:substr(address,0,128)});
 });
 return out;
}
function status(ctx){
 let c=context(ctx);let svc=c.ubus?.call('service','list',{name:'apinger'})?.apinger;let instances=[];let targets=[];let truncated=false;
 c.uci?.foreach('apinger','interface',s=>{
  if(!name_ok(s['.name'])||length(instances)>=64){truncated=true;return;}
  let name=s['.name'];let r=bounded(c.root+'/var/run/apinger-'+name+'.status',16384);
  push(instances,{name,running:!!svc?.instances?.[name]?.running,report_exists:r.exists,truncated:r.truncated});
  let found=parse_status(r.text,name);if(length(targets)+length(found)>256)truncated=true;
  for(let row in found)if(length(targets)<256)push(targets,row);
 });
 let interfaces=[];c.uci?.foreach('network','interface',s=>{if(name_ok(s['.name'])&&index(interfaces,s['.name'])<0)push(interfaces,s['.name']);});
 let job=job_status(c,'apinger');delete job.log;
 return {instances,targets,truncated,interfaces:sort(interfaces),unusable:unusable(c),enabled:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]apinger')??[])>0,rrdtool:lstat(c.root+'/usr/bin/rrdtool')?.type=='file',config_valid:config_valid(c),job};
}
function service(ctx,action){
 if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;
 if(index(['start','restart'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;
 return start(ctx,'apinger',['/etc/init.d/apinger',action]);
}
function parse_history(text){
 let rows=[];let columns=[];let truncated=false;
 for(let line in split(text??'','\n')){
  let fields=split(trim(line),/\s+/s);
  if(!length(columns)&&index(fields,'loss')>=0&&index(fields,'delay')>=0){columns=filter(fields,f=>f!='timestamp');continue;}
  let m=match(fields[0]??'',/^([0-9]+):$/s);if(!m||!length(columns))continue;
  function val(key){let v=fields[index(columns,key)+1];if(!v||!match(v,/^[+-]?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$/s))return null;let n=+v;return n>=0&&n<=100000?n:null;}
  if(length(rows)>=512){truncated=true;break;}
  // The RRD file has seconds, and 0 while nothing answers.
  let loss=val('loss'),delay=val('delay');
  if(delay!=null)delay=loss>=100&&!delay?null:int(delay*1000000+0.5)/1000.0;
  push(rows,{time:+m[1],loss,delay});
 }
 return {rows,truncated};
}
function history(ctx,target,span){
 if(!name_ok(target)||index([300,3600,86400,604800],span)<0)return STATUS.INVALID_ARGUMENT;
 let c=context(ctx);let found=false;c.uci?.foreach('apinger','target',s=>{if(s['.name']==target&&index(['1','on','true','yes','enabled'],s.rrd)>=0)found=true;});if(!found)return STATUS.NOT_FOUND;
 if(lstat(c.root+'/apinger')?.type!='directory'||lstat(c.root+'/apinger/rrd')?.type!='directory')return STATUS.NOT_FOUND;
 let path='/apinger/rrd/apinger-target-'+target+'.rrd';let file=lstat(c.root+path);if(file?.type!='file')return STATUS.NOT_FOUND;
 if(file.size>8388608)return STATUS.NOT_SUPPORTED;
 let text=c.run(['/usr/bin/rrdtool','fetch',path,'AVERAGE','--start','now-'+span,'--end','now','--resolution',''+max(1,int(span/300))]);if(text==null)return STATUS.UNKNOWN_ERROR;
 let out=parse_history(substr(text,0,65536));let last=c.run(['/usr/bin/rrdtool','last',path]);return {...out,truncated:out.truncated||length(text)>65536,updated:match(trim(last??''),/^[0-9]+$/s)?+trim(last):null};
}
export {name_ok,address_ok,uint_ok,config_valid,parse_status,parse_history,status,service,history};
