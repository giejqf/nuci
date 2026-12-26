// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lsdir} from 'fs';
import {context} from 'nuci.util';
import {start,status as job_status} from 'nuci.job';
import {STATUS} from 'nuci.rpc';
import {schema} from 'nuci.app.babeld_schema';
function name_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function device_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.:@-]*$/s)!=null;}
function ip_ok(s){
 if(type(s)!='string'||!length(s)||length(s)>45)return false;
 if(index(s,':')<0){let p=split(s,'.');if(length(p)!=4)return false;for(let n in p)if(!match(n,/^(0|[1-9][0-9]{0,2})$/s)||+n>255)return false;return true;}
 if(!match(s,/^[0-9A-Fa-f:.]+$/s))return false;
 let halves=split(s,'::');if(length(halves)>2)return false;let groups=[];for(let h in halves)if(length(h))for(let g in split(h,':'))push(groups,g);
 let count=0;for(let i=0;i<length(groups);i++){let g=groups[i];if(index(g,'.')>=0){if(i!=length(groups)-1||!ip_ok(g))return false;count+=2;}else{if(!match(g,/^[0-9A-Fa-f]{1,4}$/s))return false;count++;}}
 return length(halves)==2?count<8:count==8;
}
function uint(v,lo,hi){return type(v)=='string'&&match(v,/^[0-9]+$/s)!=null&&+v>=lo&&+v<=hi;}
function prefix_ok(v){if(type(v)!='string')return false;let p=split(v,'/');return length(p)==2&&ip_ok(p[0])&&uint(p[1],0,index(p[0],':')>=0?128:32);}
function id_ok(v){return type(v)=='string'&&match(v,/^([0-9A-Fa-f]{2}:){5}([0-9A-Fa-f]{2}:){0,2}[0-9A-Fa-f]{2}$/s)!=null&&(length(v)==17||length(v)==23);}
function action_ok(v,kind){
 if(type(v)!='string'||length(v)>256)return false;let p=split(trim(v),/\s+/s);let seen=[];
 for(let i=0;i<length(p);i++){
  let k=p[i];if(index(seen,k)>=0)return false;push(seen,k);
  if(k=='allow'||k=='deny'){if(length(p)!=1)return false;continue;}
  let val=p[++i];if(k=='metric'){if(!uint(val,0,65535))return false;}
  else if(k=='src-prefix'){if(kind!='redistribute'||!prefix_ok(val))return false;}
  else if(k=='table'){if(kind!='install'||!uint(val,1,255))return false;}
  else if(k=='pref-src'){if(kind!='install'||!ip_ok(val))return false;}
  else return false;
 }
 return length(seen)>0;
}
function field_ok(f,v,kind){
 if(v==null||v=='')return true;
 if(f.kind=='tables'){if(type(v)=='string')v=[v];if(type(v)!='array'||length(v)>32)return false;for(let n in v)if(!uint(n,1,255))return false;return true;}
 if(type(v)!='string'||length(v)>1024||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(f.kind=='enum'){if(f.key=='ignore')return index(['true','1','yes','on','enabled','false','0','no','off','disabled'],v)>=0;return index(f.choices,v)>=0;}
 if(f.kind=='uint')return uint(v,f.min,f.max);
 if(f.kind=='number')return match(v,/^[0-9]+(\.[0-9]+)?$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='device')return device_ok(v);
 if(f.kind=='ip'||f.kind=='ipv6')return ip_ok(v)&&(f.kind!='ipv6'||index(v,':')>=0);
 if(f.kind=='prefix')return prefix_ok(v);
 if(f.kind=='id')return id_ok(v);
 if(f.kind=='token')return length(v)<=64&&match(v,/^[A-Za-z0-9_.-]+$/s)!=null;
 if(f.kind=='path')return match(v,/^\/[A-Za-z0-9_./-]+$/s)!=null&&index(v,'..')<0;
 if(f.kind=='action')return action_ok(v,kind);
 return false;
}
function config_valid(ctx){
 let c=context(ctx);let rows=[];for(let k in ['general','interface','filter'])c.uci?.foreach('babeld',k,s=>push(rows,s));if(length(rows)>256)return false;
 for(let s in rows){
  let kind=s['.type'];if(!schema[kind])return false;
  for(let f in schema[kind])if(!field_ok(f,s[f.key],s.type))return false;
  // Stock init emits "ignore false" as a daemon option. Enabling removes it.
  if(kind=='interface'&&s.ignore!=null&&s.ignore!=''&&index(['true','1','yes','on','enabled'],s.ignore)<0)return false;
  if(kind=='general'&&index(['true','1','yes'],s.daemonise)>=0)return false;
  if(kind=='interface'&&s.rtt_min&&s.rtt_max&&+s.rtt_min>=+s.rtt_max)return false;
  if(kind=='filter'){
   if(index(['in','out','redistribute','install'],s.type)<0)return false;
   for(let pair in [['ip','eq','le','ge'],['src_ip','src_eq','src_le','src_ge']]){
    let maxlen=s[pair[0]]&&index(s[pair[0]],':')<0?32:128;
    for(let i=1;i<length(pair);i++)if(s[pair[i]]&&+s[pair[i]]>maxlen)return false;
    if(s[pair[2]]&&s[pair[3]]&&+s[pair[3]]>+s[pair[2]])return false;
   }
  }
 }
 return true;
}
function text(v){return type(v)=='string'?substr(v,0,128):'';}
function number(v){return type(v)=='int'||type(v)=='double'?v:null;}
function flatten(raw,kind){
 let rows=[];let truncated=false;
 for(let family in ['IPv4','IPv6'])for(let r in (type(raw?.[family])=='array'?raw[family]:[])){
  if(length(rows)>=256){truncated=true;break;}
  if(type(r)!='object')continue;
  let row={family,address:text(r.address)};
  if(kind=='neighbours')row={...row,device:text(r.dev),hello_reach:number(r.hello_reach),uhello_reach:number(r.uhello_reach),rxcost:number(r.rxcost),txcost:number(r.txcost),rtt:text(r.rtt),up:r.if_up===true};
  else if(kind=='routes')row={...row,source:text(r.src_prefix),metric:number(r.route_metric),smoothed_metric:number(r.route_smoothed_metric),refmetric:number(r.refmetric),id:text(r.id),seqno:number(r.seqno),age:number(r.age),via:text(r.via),nexthop:text(r.nexthop),installed:r.installed===true,feasible:r.feasible===true};
  else row={...row,source:text(r.src_prefix),metric:number(r.metric)};
  push(rows,row);
 }
 return {rows,truncated};
}
function status(ctx){
 let c=context(ctx);let svc=c.ubus?.call('service','list',{name:'babeld'})?.babeld;let running=false;for(let k in svc?.instances??{})running=running||!!svc.instances[k].running;
 let info=running?c.ubus?.call('babeld','get_info',{}):null;
 let neighbours=flatten(info?c.ubus?.call('babeld','get_neighbours',{}):null,'neighbours');
 let routes=flatten(info?c.ubus?.call('babeld','get_routes',{}):null,'routes');
 let xroutes=flatten(info?c.ubus?.call('babeld','get_xroutes',{}):null,'xroutes');
 let devices=filter(lsdir(c.root+'/sys/class/net')??[],device_ok);let interfaces=[];c.uci?.foreach('network','interface',s=>{if(device_ok(s['.name']))push(interfaces,s['.name']);});
 return {running,enabled:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]babeld')??[])>0,available:!!info,info:{version:text(info?.babeld_version),id:text(info?.my_id),host:text(info?.host)},neighbours:neighbours.rows,routes:routes.rows,xroutes:xroutes.rows,truncated:neighbours.truncated||routes.truncated||xroutes.truncated,devices:sort(devices),interfaces:sort(interfaces),config_valid:config_valid(c),job:job_status(c,'babeld')};
}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(ctx,'babeld',['/etc/init.d/babeld',action]);}
function report(ctx){let c=context(ctx);let out=c.run(['/sbin/logread','-e','babeld','-l','60'])??'';return {text:substr(out,0,32768),truncated:length(out)>32768};}
export {name_ok,device_ok,ip_ok,prefix_ok,id_ok,action_ok,field_ok,config_valid,flatten,status,service,report};
