// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {fields} from 'nuci.app.dawn-fields';
function mac(v){return type(v)=='string'&&match(v,/^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/s)!=null;}
function ip(v){let p=split(v,'.');if(length(p)!=4)return false;for(let x in p)if(!match(x,/^(0|[1-9][0-9]{0,2})$/s)||+x>255)return false;return true;}
function field_ok(f,v){
 if(v==null||v=='')return true;
 if(f.kind=='mac'||f.kind=='ssid'){
  let list=type(v)=='array'?v:(f.kind=='mac'?split(trim(v),/[[:space:]]+/s):[v]);if(length(list)>128)return false;
  for(let x in list)if(type(x)!='string'||length(x)<1||length(x)>(f.kind=='ssid'?32:17)||index(x,'\u0000')>=0||match(x,/[\r\n]/s)||(f.kind=='mac'&&!mac(x)))return false;
  return true;
 }
 if(type(v)!='string'||length(v)>256||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(f.kind=='bool')return v=='0'||v=='1';
 if(f.kind=='int'||f.kind=='port')return match(v,/^-?[0-9]+$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='ip')return ip(v);
 if(f.kind=='secret')return length(v)==16;
 if(f.kind=='path')return match(v,/^\/(var|tmp)\/run\/[A-Za-z0-9_./-]+$/s)!=null&&index(split(v,'/'),'..')<0;
 if(f.kind=='rrm')return match(v,/^[pPaAtT]{1,3}$/s)!=null&&length(uniq(split(uc(v),'')))==length(v);
 if(f.kind=='log')return index(['0','1','2','3'],v)>=0;
 if(f.kind=='transport'||f.kind=='kicking')return index(['0','1','2','3'],v)>=0;
 if(f.kind=='neighbor')return index(['0','1','2'],v)>=0;
 return false;
}
function config_valid(ctx){
 let c=context(ctx),sections={};
 for(let kind in ['local','network','hostapd','times'])c.uci?.foreach('dawn',kind,s=>{sections[kind]??=s;});
 c.uci?.foreach('dawn','metric',s=>{if(index(['global','802_11g','802_11a','802_11ax'],s['.name'])>=0)sections[s['.name']]=s;});
 if(!sections.network)return false;
 for(let f in fields){let groups=f.group=='band'?['802_11g','802_11a','802_11ax']:[f.group];for(let group in groups)if(!field_ok(f,sections[group]?.[f.key]))return false;}
 return true;
}
function signed(v){if(type(v)!='int'&&type(v)!='double')return null;return v>2147483647?v-4294967296:v;}
function text(v,n){return type(v)=='string'?substr(v,0,n):'';}
function obj(v){return type(v)=='object'?v:{};}
function reports(network,hearing){
 let aps=[],clients=[],probes=[],truncated=false;
 for(let ssid,bsses in obj(network))for(let bssid,ap in obj(bsses)){
  if(!mac(bssid))continue;
  if(length(aps)>=256){truncated=true;continue;}
  let identity={ssid:text(ssid,32),bssid:lc(bssid)};
  push(aps,{...identity,hostname:text(ap.hostname,64),iface:text(ap.iface,32),channel:ap.channel,freq:ap.freq,utilization:ap.channel_utilization,stations:ap.num_sta,local:!!ap.local});
  for(let address,client in obj(ap))if(mac(address)){
   if(length(clients)>=2048){truncated=true;continue;}
   push(clients,{...identity,address:lc(address),signal:signed(client.signal),rrm:text(client['rrm-caps'],8)});
  }
 }
 for(let ssid,stations in obj(hearing))for(let address,bsses in obj(stations))if(mac(address))for(let bssid,probe in obj(bsses))if(mac(bssid)){
  if(length(probes)>=2048){truncated=true;continue;}
  push(probes,{ssid:text(ssid,32),bssid:lc(bssid),address:lc(address),signal:signed(probe.signal),score:signed(probe.score),freq:probe.freq,rcpi:probe.rcpi,rsni:probe.rsni,rrm:text(probe['rrm-caps'],8)});
 }
 return {aps,clients,probes,truncated};
}
function status(ctx){
 let c=context(ctx),svc=c.ubus?.call('service','list',{name:'dawn'})?.dawn,running=false;
 for(let k,v in svc?.instances??{})if(v.running)running=true;
 // DAWN is a separate native daemon, not an rpcd-hosted object.
 let r=reports(running?c.ubus?.call('dawn','get_network',{}):{},running?c.ubus?.call('dawn','get_hearing_map',{}):{}),j=job_status(c,'dawn');
 return {...r,running,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]dawn')??[])>0,config_valid:config_valid(c),job:{running:j.running,rc:j.rc}};
}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','reload','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart','reload'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'dawn',['/etc/init.d/dawn',action]);}
export {field_ok,config_valid,reports,status,service};
