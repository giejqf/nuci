// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lsdir,lstat,open} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {schema} from 'nuci.app.bmx7_schema';
function name_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function device_ok(v){return type(v)=='string'&&length(v)<=15&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.@-]*$/s)!=null;}
function ip6(v){if(type(v)!='string'||!match(v,/^[0-9A-Fa-f:]+$/s)||index(v,':::')>=0)return false;let p=split(v,'::');if(length(p)>2)return false;let count=0;for(let half in p)if(length(half))for(let g in split(half,':')){if(!match(g,/^[0-9A-Fa-f]{1,4}$/s))return false;count++;}return length(p)==2?count<8:count==8;}
function prefix_ok(v){if(type(v)!='string')return false;let p=split(v,'/');return length(p)==2&&ip6(p[0])&&match(p[1],/^[0-9]{1,3}$/s)!=null&&+p[1]<=128;}
function path_ok(v){return type(v)=='string'&&length(v)<=200&&match(v,/^\/[A-Za-z0-9_./-]+$/s)!=null&&index(v,'..')<0;}
function field_ok(f,v){
 if(v==null||v=='')return index(['dev','unicastHna','ipVersion'],f.key)<0;
 if(type(v)!='string'||length(v)>128||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(f.kind=='enum')return index(f.choices,v)>=0;
 if(f.kind=='uint')return match(v,/^[0-9]+$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='hostname')return length(v)<=32&&match(v,/^[A-Za-z0-9][A-Za-z0-9_.-]*$/s)!=null;
 if(f.kind=='device')return device_ok(v);
 if(f.kind=='prefix')return prefix_ok(v);
 if(f.kind=='autoPrefix')return prefix_ok(v)&&match(v,/\/16$/s)!=null;
 if(f.kind=='linkPrefix')return prefix_ok(v)&&match(v,/^[Ff][Ee][89aAbB]/s)!=null;
 return false;
}
function configs(ctx){let c=context(ctx);let out=[];for(let k in ['bmx7','dev','unicastHna','ipVersion'])c.uci?.foreach('bmx7',k,s=>push(out,s));return out;}
function config_valid(ctx){
 let c=context(ctx);let rows=configs(c);if(length(rows)>256)return false;let general=false,route=0,devs=[];
 for(let s in rows){let k=s['.type'];if(k=='bmx7'&&s['.name']!='general')continue;if(k=='bmx7')general=true;if(k=='ipVersion'&&++route>1)return false;
  for(let f in schema[k])if(!field_ok(f,s[f.key]))return false;
  if(k=='dev'){if(index(devs,s.dev)>=0)return false;push(devs,s.dev);}
  if(k=='bmx7'){
   if(s.runtimeDir&&!path_ok(s.runtimeDir))return false;
   if(+(s.txMinInterval??'100')>+(s.txAvgInterval??'800'))return false;
  }
 }
 return general;
}
function bounded(path,limit){let st=lstat(path);if(st?.type!='file')return {data:null,truncated:false,mtime:null};if(st.size>limit)return {data:null,truncated:true,mtime:st.mtime};let f=open(path,'r');if(!f)return {data:null,truncated:false,mtime:null};let text=f.read(limit+1)??'';f.close();if(length(text)>limit)return {data:null,truncated:true,mtime:st.mtime};try{return {data:json(text),truncated:false,mtime:st.mtime};}catch(e){return {data:null,truncated:false,mtime:st.mtime};}}
function clean(v){return type(v)=='string'?substr(v,0,160):type(v)=='int'||type(v)=='double'?v:null;}
const COLUMNS={status:['shortId','nodeId','name','nodeKey','linkKeys','version','cv','primaryIp','uptime','cpu','mem','nbs','rts','nodes'],interfaces:['dev','state','type','channel','rateMax','localIp','globalIp','rts','rxBpP','txBpP','linkKey'],links:['shortId','name','nbLocalIp','dev','rts','rq','tq','rxRate','txRate','linkKey'],originators:['shortId','name','primaryIp','dev','nbShortId','nbName','metric','hops','lastRef','lastDesc'],routes:['destination','destination_label','next','next_label','cost_text','hops','device']};
function normalize(raw,kind){
 let data=raw?.[kind];if(kind=='status'){let out={};if(type(data)=='object')for(let key in COLUMNS.status)out[key]=clean(data[key]);if(type(out.cpu)=='string'&&match(out.cpu,/^[0-9]+(\.[0-9]+)?$/s))out.cpu=+out.cpu;return {info:out,rows:[],truncated:false};}
 let rows=[];let truncated=false;if(type(data)!='array')return {info:{},rows,truncated};
 for(let row in data){if(length(rows)>=256){truncated=true;break;}if(type(row)!='object')continue;let out={};for(let key in COLUMNS[kind]??[])out[key]=clean(row[key]);push(rows,out);}
 return {info:{},rows,truncated};
}
function status(ctx){
 let c=context(ctx);let svc=c.ubus?.call('service','list',{name:'bmx7'})?.bmx7;let running=false;for(let n,s in svc?.instances??{})if(s.running)running=true;
 let runtime=c.uci?.get('bmx7','general','runtimeDir')??'/var/run/bmx7';let dir=path_ok(runtime)?c.root+runtime+'/json':null;
 if(dir&&lstat(c.root+runtime)?.type!='directory')dir=null;if(dir&&lstat(dir)?.type!='directory')dir=null;
 let json_configured=false;c.uci?.foreach('bmx7','plugin',s=>{if(s.plugin=='bmx7_json.so')json_configured=true;});
 if(!json_configured||c.uci?.get('bmx7','general','jsonUpdateInterval')=='0')dir=null;
 let out={info:{},interfaces:[],links:[],originators:[],routes:[],truncated:false,sampled:null};
 if(running&&dir)for(let kind in ['status','interfaces','links']){let r=bounded(dir+'/'+kind,262144),p=normalize(r.data,kind);if(kind=='status'){out.info=p.info;out.sampled=r.mtime;}else out[kind]=p.rows;out.truncated=out.truncated||r.truncated||p.truncated;}

 if(running&&dir&&lstat(dir+'/originators')?.type=='directory'){
  for(let filename in sort(lsdir(dir+'/originators')??[])){
   if(length(filename)!=56||!match(filename,/^[0-9A-Fa-f]+$/s))continue;
   if(length(out.originators)>=256){out.truncated=true;break;}
   let r=bounded(dir+'/originators/'+filename,8192);
   out.truncated=out.truncated||r.truncated;
   if(type(r.data)=='object')for(let row in normalize({originators:[r.data]},'originators').rows)push(out.originators,row);
  }
 }
 if(running&&dir&&lstat(dir+'/netjson')?.type=='directory'){
  let r=bounded(dir+'/netjson/network-routes.json',262144),p=normalize(r.data,'routes');
  out.routes=p.rows;out.truncated=out.truncated||r.truncated||p.truncated;
 }
 return {...out,running,available:!!out.info.shortId,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]bmx7')??[])>0,json_configured,runtime:path_ok(runtime)?runtime:null,devices:sort(filter(lsdir(c.root+'/sys/class/net')??[],device_ok)),config_valid:config_valid(c),job:job_status(c,'bmx7')};
}
function service(ctx,action){
 if(type(action)!='string'||index(['start','stop','restart','reload','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;
 if(index(['start','restart','reload'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;
 return start(ctx,'bmx7',action=='reload'?['/usr/sbin/bmx7','-f','/etc/config/bmx7','-c','configReload']:['/etc/init.d/bmx7',action]);
}
function report(ctx){let c=context(ctx),out=c.run(['/sbin/logread','-e','bmx7','-l','60'])??'';return {text:substr(out,0,32768),truncated:length(out)>32768};}
export {name_ok,device_ok,ip6,prefix_ok,path_ok,field_ok,config_valid,normalize,status,service,report};
