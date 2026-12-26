// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lsdir} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
const MAX_RULES=262144;
// Without the init script nothing reloads the firewall when the settings change; it registers that trigger when it runs.
const FOLLOW='/etc/init.d/bcp38 enable && exec /etc/init.d/bcp38 start';
const DEVICE=/^[A-Za-z0-9_][A-Za-z0-9_.@-]*$/s;
function device_ok(v){return type(v)=='string'&&length(v)<=15&&match(v,DEVICE)!=null;}
function enabled(v){return index(['1','true','yes','on','enabled'],v)>=0;}
function network(v){
 if(type(v)!='string')return null;let p=split(v,'/');if(length(p)>2)return null;let parts=split(p[0],'.');if(length(parts)!=4)return null;
 let value=0;for(let n in parts){if(!match(n,/^(0|[1-9][0-9]{0,2})$/s)||+n>255)return null;value=value*256+(+n);}
 let prefix=length(p)==2?p[1]:'32';if(!match(prefix,/^[0-9]{1,2}$/s)||+prefix>32)return null;
 let span=1<<(32-(+prefix));let first=int(value/span)*span;let octets=[];for(let shift in [24,16,8,0])push(octets,int(first/(1<<shift))%256);
 return {first,last:first+span-1,canonical:join('.',octets)+'/'+(+prefix)};
}
function list(v){return type(v)=='array'?v:v==null||v==''?[]:[v];}
function first_config(ctx){let c=context(ctx);let rows=[];c.uci?.foreach('bcp38','bcp38',s=>push(rows,s));return {first:rows[0],count:length(rows)};}
function config_valid(ctx){
 let s=first_config(ctx).first;if(!s)return false;
 if(s.enabled!=null&&index(['0','1','false','true','no','yes','off','on','disabled','enabled'],s.enabled)<0)return false;
 if(s.interface&&!device_ok(s.interface)||enabled(s.enabled)&&!device_ok(s.interface))return false;
 if(s.detect_upstream!=null&&index(['0','1'],s.detect_upstream)<0)return false;
 if(s.priority&&(!match(s.priority,/^-?[0-9]+$/s)||+s.priority< -2147483648||+s.priority>2147483647))return false;
 for(let k in ['match','nomatch']){let rows=list(s[k]);if(length(rows)>256)return false;let ranges=[];for(let row in rows){let r=network(row);if(!r)return false;for(let prior in ranges)if(r.first<=prior.last&&prior.first<=r.last)return false;push(ranges,r);}}
 return true;
}
function parse_rules(raw){
 let out={active:false,match:[],nomatch:[],devices:[],priority:null,counters:{dhcp:{packets:0,bytes:0},outgoing:{packets:0,bytes:0},incoming:{packets:0,bytes:0}},truncated:false};
 if(type(raw?.nftables)!='array')return out;
 for(let row in raw.nftables){
  if(row.table?.family=='ip'&&row.table.name=='bcp38')out.active=true;
  let s=row.set;if(s?.table=='bcp38'&&index(['bcp38-match','bcp38-nomatch'],s.name)>=0){let key=s.name=='bcp38-match'?'match':'nomatch';for(let e in type(s.elem)=='array'?s.elem:[]){let text=type(e)=='string'?e:type(e?.prefix)=='object'?e.prefix.addr+'/'+e.prefix.len:'';let n=network(text);if(!n)continue;if(length(out[key])>=256){out.truncated=true;break;}push(out[key],n.canonical);}}
  if(row.chain?.table=='bcp38'&&row.chain.hook=='input'&&type(row.chain.prio)=='int')out.priority=row.chain.prio;
  let rule=row.rule;if(rule?.table!='bcp38'||rule.chain!='bcp38'||type(rule.expr)!='array')continue;
  let kind='dhcp';let counter=null;
  for(let expr in rule.expr){if(type(expr)!='object')continue;if(expr.counter)counter=expr.counter;if('reject' in expr)kind='outgoing';if('drop' in expr)kind='incoming';let m=expr.match;if(index(['oifname','iifname'],m?.left?.meta?.key)>=0&&device_ok(m.right)&&index(out.devices,m.right)<0)push(out.devices,m.right);}
  if(counter&&type(counter.packets)=='int'&&type(counter.bytes)=='int'&&counter.packets>=0&&counter.bytes>=0)out.counters[kind]={packets:counter.packets,bytes:counter.bytes};
 }
 return out;
}
function status(ctx){
 let c=context(ctx);let text=c.run(['/usr/sbin/nft','-j','list','table','ip','bcp38'],MAX_RULES+1);let raw=null;let long=length(text??'')>MAX_RULES;try{if(text&&!long)raw=json(text);}catch(e){}
 let runtime=parse_rules(raw);if(long){runtime.active=true;runtime.truncated=true;}
 let conf=first_config(c);
 return {...runtime,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]bcp38')??[])>0,devices_available:sort(filter(lsdir(c.root+'/sys/class/net')??[],device_ok)),configured:enabled(conf.first?.enabled),sections:conf.count,config_valid:config_valid(c),job:job_status(c,'bcp38')};
}
function service(ctx,action){
 if(type(action)!='string'||index(['reload','stop','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;
 if(action=='reload'&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;
 let argv=action=='reload'?['/usr/lib/bcp38/run.sh']:action=='stop'?['/usr/lib/bcp38/run.sh','stop']:action=='enable'?['/bin/sh','-c',FOLLOW]:['/etc/init.d/bcp38','disable'];
 return start(ctx,'bcp38',argv);
}
export {device_ok,enabled,network,config_valid,parse_rules,status,service};
