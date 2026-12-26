// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lsdir,stat,lstat,mkdir,readfile,writefile,chmod,unlink,open} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
// Lengths are checked apart: a large repeat count makes a regex slow to compile.
function name_ok(v){return type(v)=='string'&&length(v)<=23&&match(v,/^[A-Za-z0-9_]+$/s)!=null;}
function device_ok(v){return type(v)=='string'&&length(v)<=15&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;}
function words(v){return type(v)=='string'?(length(trim(v))?split(trim(v),/[[:space:]]+/s):[]):null;}
function ipv4(v){let p=split(v,'.');if(length(p)!=4)return false;for(let x in p)if(!match(x,/^(0|[1-9][0-9]{0,2})$/s)||+x>255)return false;return true;}
function ipv6(v){if(!match(v,/^[0-9a-fA-F:]+$/s)||index(v,':::')>=0)return false;let parts=split(v,'::'),n=0;if(length(parts)>2||(length(parts)==1&&(substr(v,0,1)==':'||substr(v,-1)==':')))return false;for(let p in parts)if(length(p))for(let g in split(p,':')){if(!match(g,/^[0-9a-fA-F]{1,4}$/s))return false;n++;}return length(parts)==2?n<8:n==8;}
function ip_field(v){
 if(v=='*')return true;let six=substr(v,0,1)=='['&&substr(v,-1)==']';if(six)v=substr(v,1,length(v)-2);
 let parts=split(v,'/');if(length(parts)>2)return false;
 let range=split(parts[0],'-');if(length(range)>2||length(parts)==2&&length(range)>1)return false;
 for(let ip in range)if(!(six?ipv6(ip):ipv4(ip)))return false;
 return length(parts)==1||match(parts[1],/^[0-9]{1,3}$/s)!=null&&+parts[1]<=(six?128:32);
}
function field_ok(k,v){
 if(type(v)!='string'||length(v)>1024||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(k=='enabled')return v=='0'||v=='1';
 if(k=='tmpdir')return length(v)<=69&&match(v,/^\/tmp\/[A-Za-z0-9_-]+$/s)!=null;
 if(k=='ssid')return length(v)>0&&length(v)<=32;
 if(k=='bridge')return device_ok(v);
 if(k=='data_channels'||k=='filters'||k=='interfaces'){let list=words(v);if(!list||length(list)>(k=='interfaces'?64:10))return false;for(let x in list)if(!(k=='interfaces'?device_ok(x):name_ok(x)))return false;return true;}
 if(k=='mac')return v=='*'||match(v,/^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/s)!=null;
 if(k=='packet_size')return v=='*'||match(v,/^[0-9]{1,5}$/s)!=null&&+v<=65535;
 if(k=='source_ip')return ip_field(v);
 if(k=='source_port'||k=='dest_port'){if(v=='*')return true;let a=split(v,'-');if(length(a)>2)return false;for(let p in a)if(!match(p,/^[0-9]{1,5}$/s)||+p>65535)return false;return length(a)==1||+a[0]<=+a[1];}
 if(k=='protocol')return index(['*','any','any4','any6','tcp','tcp4','tcp6','udp','udp4','udp6'],v)>=0;
 return true;
}
function configs(ctx){let c=context(ctx),out={};for(let kind in ['general','channel-set','datachannel','filter','filter-set'])c.uci?.foreach('dcwapd',kind,s=>{out[s['.name']]=s;});return out;}
function config_valid(ctx){
 let all=configs(ctx),general=all.general;if(general?.['.type']!='general'||!field_ok('enabled',general.enabled)||!field_ok('tmpdir',general.tmpdir))return false;
 if(all.TFP_Default?.['.type']!='filter-set')return false;
 let sets=0,ssid_map={};
 for(let name,s in all){
  if(!name_ok(name))return false;let kind=s['.type'],keys=kind=='general'?['enabled','tmpdir']:kind=='channel-set'?['enabled','ssid','bridge','data_channels']:kind=='datachannel'?['ssid','bridge','interfaces']:kind=='filter'?['packet_size','source_ip','source_port','protocol','dest_port']:['mac','filters'];
  for(let k in keys)if(!field_ok(k,s[k]??(k=='interfaces'?'':'')))return false;
  if(kind=='filter-set'){if(++sets>32)return false;let refs=words(s.filters);if(!length(refs))return false;for(let id in refs)if(all[id]?.['.type']!='filter')return false;}
  if(kind=='channel-set'&&s.enabled=='1'){let refs=words(s.data_channels);if(!length(refs))return false;for(let id in refs)if(all[id]?.['.type']!='datachannel'||all[id].ssid==s.ssid||all[id].bridge==s.bridge)return false;}
  if((kind=='channel-set'&&s.enabled=='1')||kind=='datachannel'){if(ssid_map[s.ssid]&&ssid_map[s.ssid]!=s.bridge)return false;ssid_map[s.ssid]=s.bridge;}
  if(kind=='filter'&&s.source_ip!='*'){let six=substr(s.source_ip,0,1)=='[',family=substr(s.protocol,-1);if(family=='4'&&six||family=='6'&&!six)return false;}
 }
 return true;
}
function missing_bridges(ctx){let c=context(ctx),all=configs(c),missing=[];for(let name,s in all)if(s['.type']=='channel-set'&&s.enabled=='1'){let bridges=[s.bridge];for(let id in words(s.data_channels)??[])push(bridges,all[id]?.bridge);for(let bridge in bridges)if(device_ok(bridge)&&!stat(c.root+'/sys/class/net/'+bridge+'/bridge')&&index(missing,bridge)<0)push(missing,bridge);}return missing;}
function runtime_valid(ctx){let c=context(ctx),all=configs(c);return config_valid(c)&&all.general.enabled=='1'&&!length(missing_bridges(c))&&stat(c.root+'/proc/macremapctl')!=null;}
// Fixture roots belong to the host test UID; production always requires root.
function owned(c,s){return s?.uid==(c.root?lstat(c.root)?.uid:0);}
function generated(ctx){let c=context(ctx),st=lstat(c.root+'/tmp/nuci-dcwapd-generated.json');if(st&&(st.type!='file'||!owned(c,st)||st.perm.group_write||st.perm.other_write))return null;let raw=readfile(c.root+'/tmp/nuci-dcwapd-generated.json'),v=null;try{if(raw&&length(raw)<8192)v=json(raw);}catch(e){}if(!v||!field_ok('tmpdir',v.dir)||type(v.profiles)!='array'||length(v.profiles)>32)return null;for(let name in v.profiles)if(!name_ok(name))return null;return v;}
function profile_names(ctx){let out=[];for(let name,s in configs(ctx))if(s['.type']=='filter-set')push(out,name);return out;}
function unexpected_files(ctx){let c=context(ctx),path=configs(c).general?.tmpdir;if(!field_ok('tmpdir',path))return [];let names=profile_names(c),prior=generated(c),out=[];for(let file in lsdir(c.root+path)??[])if(substr(file,-4)=='.tfp'){let name=substr(file,0,length(file)-4);if(index(names,name)<0&&!(prior?.dir==path&&index(prior.profiles,name)>=0)&&length(out)<64)push(out,substr(file,0,128));}return out;}
function cleanup_generated(ctx){let c=context(ctx),prior=generated(c);if(prior&&lstat(c.root+prior.dir)?.type=='directory'&&owned(c,lstat(c.root+prior.dir)))for(let name in prior.profiles)unlink(c.root+prior.dir+'/'+name+'.tfp');let st=lstat(c.root+'/tmp/nuci-dcwapd-generated.json');if(st&&st.type=='file'&&owned(c,st))unlink(c.root+'/tmp/nuci-dcwapd-generated.json');}
function prepare_runtime(ctx){
 let c=context(ctx);if(!runtime_valid(c)||length(unexpected_files(c)))return 2;
 let dir=configs(c).general.tmpdir,path=c.root+dir,st=lstat(path),state=c.root+'/tmp/nuci-dcwapd-generated.json',record=lstat(state);
 if(st&&(st.type!='directory'||!owned(c,st))||record&&(record.type!='file'||!owned(c,record)||record.perm.group_write||record.perm.other_write))return 2;
 if(!st&&!mkdir(path,448))return 1;chmod(path,448);
 let names=profile_names(c),prior=generated(c);if(prior&&lstat(c.root+prior.dir)?.type=='directory'&&owned(c,lstat(c.root+prior.dir)))for(let name in prior.profiles)if(prior.dir!=dir||index(names,name)<0)unlink(c.root+prior.dir+'/'+name+'.tfp');
 for(let name in names){let file=lstat(path+'/'+name+'.tfp');if(file&&(file.type!='file'||!owned(c,file)||file.perm.group_write||file.perm.other_write))return 2;}
 let output=sprintf('%J',{dir,profiles:names}),f=open(state,'w',384);if(!f)return 1;let written=f.write(output);f.close();chmod(state,384);return written==length(output)?0:1;
}
function parse_kernel(text){let limited=substr(text??'',0,65536),f=match(limited,/Filters: \(Total Count ([0-9]+)\)/s),r=match(limited,/Remap Entries: \(Total Count ([0-9]+)\)/s);return {filters:f?+f[1]:0,remaps:r?+r[1]:0,output:limited,truncated:length(text??'')>65536};}
function status(ctx){let c=context(ctx),svc=c.ubus?.call('service','list',{name:'nuci-dcwapd'})?.['nuci-dcwapd'],running=false;for(let k,v in svc?.instances??{})if(v.running)running=true;let j=job_status(c,'dcwapd'),kernel=stat(c.root+'/proc/macremapctl')!=null;return {running,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]nuci-dcwapd')??[])>0,configured:configs(c).general?.enabled=='1',config_valid:config_valid(c),missing_bridges:missing_bridges(c),unexpected_files:unexpected_files(c),kernel_available:kernel,kernel:parse_kernel(kernel?c.run(['/bin/mrmctl','show']):''),interfaces:sort(filter(lsdir(c.root+'/sys/class/net')??[],device_ok)),job:{running:j.running,rc:j.rc}};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart'],action)>=0&&!runtime_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'dcwapd',['/etc/init.d/nuci-dcwapd',action]);}
export {name_ok,device_ok,words,field_ok,configs,config_valid,missing_bridges,runtime_valid,prepare_runtime,cleanup_generated,unexpected_files,parse_kernel,status,service};
