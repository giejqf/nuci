// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lstat} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {schema} from 'nuci.app.coovachilli_schema';
import {device_ok} from 'nuci.app.coovachilli_guard';
function name_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function ip_ok(v){if(type(v)!='string')return false;let p=split(v,'.');if(length(p)!=4)return false;for(let a in p)if(!match(a,/^(0|[1-9][0-9]{0,2})$/s)||+a>255)return false;return true;}
function host_ok(v){if(ip_ok(v))return true;if(type(v)!='string'||length(v)>253)return false;for(let p in split(v,'.'))if(length(p)>63||!match(p,/^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/s))return false;return true;}
function safe(v){return type(v)=='string'&&length(v)<=2048&&index(v,'\u0000')<0&&!match(v,/[\r\n"\\]/s);}
function mac_ok(v){return type(v)=='string'&&match(v,/^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/s)!=null;}
function field_ok(kind,v){
 if(v==null||v=='')return true;if(!safe(v))return false;
 if(kind=='bool')return index(['0','1','true','false'],v)>=0;
 if(kind=='ipv6mode')return index(['6and4','4to6','6to4'],v)>=0;
 if(kind=='int'||kind=='port')return match(v,/^[0-9]+$/s)!=null&&+v<=(kind=='port'?65535:4294967295);
 if(kind=='ip')return ip_ok(v);
 if(kind=='host')return host_ok(v);
 if(kind=='device')return device_ok(v);
 if(kind=='name')return name_ok(v);
 if(kind=='cidr'){let p=split(v,'/');return length(p)==2&&ip_ok(p[0])&&match(p[1],/^[0-9]{1,2}$/s)!=null&&+p[1]<=32;}
 if(kind=='path')return match(v,/^\/[A-Za-z0-9_./+-]+$/s)!=null&&index(split(v,'/'),'..')<0&&index(split(v,'/'),'.')<0;
 if(kind=='url')return match(v,/^https?:\/\/[^[:space:]]+$/s)!=null;
 if(kind=='mac'||kind=='macs'){for(let m in split(v,','))if(!mac_ok(trim(m)))return false;return true;}
 if(kind=='csv'){for(let x in split(v,','))if(!match(trim(x),/^[A-Za-z0-9_.:\/-]+$/s))return false;}
 return true;
}
function valid_section(s){
 for(let k,v in s){if(substr(k,0,1)=='.')continue;if(!safe(v))return false;}
 for(let f in schema)if(!field_ok(f.kind,s[f.key]))return false;
 if(s.network&&s.dhcpif)return false;
 if(s.dhcpstart&&s.dhcpend&&+s.dhcpstart>+s.dhcpend)return false;
 if(index(['1','true'],s.disabled)<0&&(!s.tundev||(!s.dhcpif&&!s.network)))return false;
 return true;
}
function sections(c){let out=[];c.uci?.foreach('chilli','chilli',s=>push(out,s));return out;}
function config_valid(ctx){let s=sections(context(ctx));if(length(s)>32)return false;for(let x in s)if(!name_ok(x['.name'])||!valid_section(x))return false;return true;}
function parse_clients(raw){let rows=[],truncated=length(raw??'')>65536;for(let line in split(substr(raw??'',0,65536),'\n')){let p=split(trim(line),/[[:space:]]+/s);if(length(p)<3||!mac_ok(p[0])||!ip_ok(p[1])||index(['none','drop','pass','dnat','splash','layer2'],p[2])<0)continue;if(length(rows)>=256){truncated=true;break;}let end=5;while(end<length(p)&&!match(p[end],/^[0-9]+\/[0-9]+$/s))end++;push(rows,{mac:replace(uc(p[0]),'-',':'),ip:p[1],state:p[2],authenticated:p[4]=='1',username:end>5?substr(join(' ',slice(p,5,end)),0,128):'',session_time:end<length(p)?+split(p[end],'/')[0]:null});}return {rows,truncated};}
function socket(id){return '/var/run/chilli_'+id+'.sock';}
function status(ctx,selected){if(selected!=null&&selected!=''&&!name_ok(selected))return STATUS.INVALID_ARGUMENT;let c=context(ctx),svc=c.ubus?.call('service','list',{name:'chilli'})?.chilli,out=[],all_valid=config_valid(c);for(let s in sections(c)){let id=s['.name'];if(!name_ok(id))continue;let running=!!svc?.instances?.[id]?.running,clients={rows:[],truncated:false};if(running&&id==selected&&(ctx?.socket_stat??lstat)(c.root+socket(id))?.type=='socket')clients=parse_clients(c.run(['/usr/bin/timeout','1','/usr/sbin/chilli_query','-s',socket(id),'list']));push(out,{id,running,disabled:index(['1','true'],s.disabled)>=0,clients:clients.rows,truncated:clients.truncated});}let j=job_status(c,'coovachilli');return {running:length(filter(out,x=>x.running))>0,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]chilli')??[])>0,config_valid:all_valid,instances:out,job:{running:j.running,rc:j.rc}};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','reload','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart','reload'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'coovachilli',['/usr/libexec/nuci/coovachilli-service',action]);}
function client(ctx,id,mac,action){if(!name_ok(id)||!mac_ok(mac)||index(['authorize','logout'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx),found=false;for(let s in sections(c))if(s['.name']==id)found=true;if(!found)return STATUS.NOT_FOUND;if((ctx?.socket_stat??lstat)(c.root+socket(id))?.type!='socket')return STATUS.NO_DATA;let argv=['/usr/bin/timeout','2','/usr/sbin/chilli_query','-s',socket(id),action];if(action=='authorize')push(argv,'mac',mac,'username','NuCI');else push(argv,mac);return start(c,'coovachilli',argv);}
export {name_ok,ip_ok,mac_ok,field_ok,valid_section,config_valid,parse_clients,status,service,client};
