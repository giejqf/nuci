// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lstat,stat,open,mkdir,realpath} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {fields,legacy} from 'nuci.app.dump1090-fields';
function path_ok(v){return type(v)=='string'&&length(v)<=512&&match(v,/^\/[A-Za-z0-9_./ -]+$/s)!=null&&index(split(v,'/'),'..')<0;}
function output_ok(v){return path_ok(v)&&match(v,/^\/(var\/run|tmp|mnt|opt|srv)\/.+/s)!=null;}
function ip_ok(v){if(index(v,':')<0){let p=split(v,'.');if(length(p)!=4)return false;for(let n in p)if(!match(n,/^[0-9]{1,3}$/s)||+n>255)return false;return true;}if(!match(v,/^[0-9a-fA-F:]+$/s)||index(v,':::')>=0)return false;let p=split(v,'::'),count=0;if(length(p)>2)return false;for(let a in p)if(length(a))for(let b in split(a,':')){if(!match(b,/^[0-9a-fA-F]{1,4}$/s))return false;count++;}return length(p)==2?count<8:count==8&&substr(v,0,1)!=':'&&substr(v,-1)!=':';}
function field_ok(f,v){if(v==null||v=='')return true;if(type(v)!='string'||length(v)>512||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(f.kind=='bool')return index(['0','1'],v)>=0;
 if(f.kind=='enum')return index(f.choices,v)>=0;
 if(f.kind=='device')return length(v)<=128&&match(v,/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/s)!=null;
 if(f.kind=='input')return path_ok(v);
 if(f.kind=='output')return output_ok(v);
 if(f.kind=='ip')return ip_ok(v);
 if(f.kind=='ports'){let p=split(v,',');if(length(p)>32)return false;if(v=='0')return true;let seen={};for(let n in p){if(!match(n,/^[0-9]{1,5}$/s)||+n<1||+n>65535||seen[+n])return false;seen[+n]=true;}return true;}
 if(f.kind=='int')return match(v,/^[0-9]+$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='float')return match(v,/^-?([0-9]+(\.[0-9]+)?|\.[0-9]+)$/s)!=null&&+v>=f.min&&+v<=f.max;
 return false;
}
function directory_safe(c,path){let s=lstat(c.root+path);return s==null||s.type=='directory'&&s.uid==(c.root?lstat(c.root)?.uid:0)&&!s.perm.group_write&&!s.perm.other_write;}
function canonical(c,path){let probe=c.root+replace(path,/\/+$/s,''),suffix=[];for(let i=0;i<128;i++){let full=realpath(probe);if(full)return replace(full,/\/$/s,'')+(length(suffix)?'/'+join('/',suffix):'');let parts=split(probe,'/');if(length(parts)<2)return null;unshift(suffix,pop(parts));probe=join('/',parts)||'/';}return null;}
function config_valid(ctx){let c=context(ctx),valid=true,count=0,outputs=[];c.uci?.foreach('dump1090','dump1090',s=>{
 if(++count>16||length(s['.name'])>64||!match(s['.name']??'',/^[A-Za-z0-9_]+$/s)){valid=false;return;}
 for(let f in fields)if(!field_ok(f,s[f.key]))valid=false;
 if(s.fix=='1'&&s.no_fix=='1')valid=false;
 if(s.disabled!='1'&&s.write_json){let raw=replace(s.write_json,/\/+$/s,''),path=canonical(c,raw);if(!directory_safe(c,raw)||!path)valid=false;for(let p in outputs)if(path==p||index(path,p+'/')==0||index(p,path+'/')==0)valid=false;push(outputs,path);}
 });return valid;}
function bounded_json(c,path){let st=lstat(c.root+path);if(st?.type!='file'||st.size>262144)return null;let f=open(c.root+path,'r');if(!f)return null;let raw=f.read(262145);f.close();try{return json(raw);}catch(e){return null;}}
function num(v,min,max){return (type(v)=='int'||type(v)=='double')&&v>=min&&v<=max?v:null;}
function text(v,n){return type(v)=='string'?substr(v,0,n):'';}
function aircraft(data){let rows=[],truncated=false,seen={};for(let a in type(data?.aircraft)=='array'?data.aircraft:[]){if(length(rows)>=500){truncated=true;break;}if(!match(a.hex??'',/^~?[a-fA-F0-9]{6}$/s))continue;let hex=lc(a.hex);if(seen[hex])continue;seen[hex]=true;push(rows,{hex,flight:trim(text(a.flight,16)),squawk:text(a.squawk,4),altitude:num(a.alt_baro,-2000,100000),ground:a.alt_baro=='ground',speed:num(a.gs,0,2000),track:num(a.track,0,360),lat:num(a.lat,-90,90),lon:num(a.lon,-180,180),messages:num(a.messages,0,2147483647),seen:num(a.seen,0,86400),rssi:num(a.rssi,-200,100),category:text(a.category,4),emergency:text(a.emergency,32)});}return {rows,truncated};}
function read_instance(ctx,s){let c=context(ctx),path=s.write_json;if(!output_ok(path)||!directory_safe(c,path))return {available:false,aircraft:[],receiver:null,stats:null,truncated:false};let a=bounded_json(c,path+'/aircraft.json'),r=bounded_json(c,path+'/receiver.json'),statistics=bounded_json(c,path+'/stats.json'),parsed=aircraft(a),total=statistics?.total??null;
 let receiver=r?{version:text(r.version,80),refresh:num(r.refresh,0,3600000),lat:num(r.lat,-90,90),lon:num(r.lon,-180,180)}:null;
 let stats=total?{start:num(total.start,0,99999999999),end:num(total.end,0,99999999999),messages:num(total.messages,0,999999999999),tracks_all:num(total.tracks?.all,0,999999999999),tracks_single:num(total.tracks?.single_message,0,999999999999),remote_accepted:type(total.remote?.accepted)=='array'?slice(total.remote.accepted,0,4):[],remote_bad:num(total.remote?.bad,0,999999999999),cpr_global_ok:num(total.cpr?.global_ok,0,999999999999),cpr_local_ok:num(total.cpr?.local_ok,0,999999999999)}:null;
 return {available:a!=null,updated:num(a?.now,0,99999999999),messages:num(a?.messages,0,999999999999),aircraft:parsed.rows,receiver,stats,truncated:parsed.truncated,stale:a==null||time()-(a.now??0)>max(10,+(s.write_json_every??'1')*3)};
}
function status(ctx){let c=context(ctx),svc=c.ubus?.call('service','list',{name:'nuci-dump1090'})?.['nuci-dump1090'],running=false,count=0;for(let k,v in svc?.instances??{})if(v.running){running=true;count++;}let instances=[],budget=500;c.uci?.foreach('dump1090','dump1090',s=>{if(length(instances)<16){let info=read_instance(c,s);if(length(info.aircraft)>budget){info.aircraft=slice(info.aircraft,0,budget);info.truncated=true;}budget-=length(info.aircraft);push(instances,{name:s['.name'],disabled:s.disabled=='1',...info});}});let j=job_status(c,'dump1090');return {running,running_instances:count,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]nuci-dump1090')??[])>0,config_valid:config_valid(c),instances,job:{running:j.running,rc:j.rc}};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);if(index(['start','restart'],action)>=0&&!config_valid(c))return STATUS.INVALID_ARGUMENT;return start(c,'dump1090',['/etc/init.d/nuci-dump1090',action]);}
function report(ctx){let c=context(ctx),out=c.run(['/sbin/logread','-e','dump1090','-l','80'])??'';return {text:substr(out,-32768),truncated:length(out)>32768};}
export {path_ok,output_ok,ip_ok,field_ok,directory_safe,config_valid,bounded_json,aircraft,read_instance,status,service,report};
