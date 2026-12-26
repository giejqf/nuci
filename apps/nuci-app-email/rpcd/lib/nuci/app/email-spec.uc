// SPDX-License-Identifier: Apache-2.0
'use strict';
import {fields as schema,roles as file_roles} from 'nuci.app.email-fields';
const fields=schema,roles=file_roles;
function name_ok(v){return type(v)=='string'&&length(v)<=64&&match(v,/^[A-Za-z0-9_]+$/s)!=null;}
function path_ok(v){return type(v)=='string'&&length(v)<=512&&match(v,/^\/[A-Za-z0-9_./ -]+$/s)!=null&&index(split(v,'/'),'..')<0;}
function directory_ok(v){return path_ok(v)&&match(v,/^\/(var\/spool|var\/log|var\/run|tmp|mnt|opt|srv)\/.+/s)!=null;}
function ip_ok(v){if(type(v)!='string')return false;if(index(v,':')<0){let p=split(v,'.');if(length(p)!=4)return false;for(let n in p)if(!match(n,/^[0-9]{1,3}$/s)||+n>255)return false;return true;}if(!match(v,/^[0-9a-fA-F:]+$/s)||index(v,':::')>=0)return false;let p=split(v,'::'),n=0;if(length(p)>2)return false;for(let a in p)if(length(a))for(let g in split(a,':')){if(!match(g,/^[0-9a-fA-F]{1,4}$/s))return false;n++;}return length(p)==2?n<8:n==8&&substr(v,0,1)!=':'&&substr(v,-1)!=':';}
function host_ok(v){if(type(v)!='string'||length(v)>253)return false;if(ip_ok(v))return true;for(let label in split(v,'.'))if(length(label)>63||!match(label,/^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/s))return false;return true;}
function endpoint_ok(v){if(type(v)!='string'||length(v)>300)return false;let m=match(v,/^\[([^\]]+)\]:([0-9]{1,5})$/s);if(m)return ip_ok(m[1])&&+m[2]>0&&+m[2]<=65535;m=match(v,/^([^:]+):([0-9]{1,5})$/s);return m!=null&&host_ok(m[1])&&+m[2]>0&&+m[2]<=65535;}
function words(v){return type(v)=='array'?v:type(v)=='string'&&length(trim(v))?split(trim(v),/[[:space:]]+/s):[];}
function list(v){return type(v)=='array'?v:v==null||v==''?[]:[v];}
function clean(v,max_){return type(v)=='string'&&length(v)<=(max_??1024)&&index(v,'\u0000')<0&&!match(v,/[\r\n]/s);}
function program_ok(v){if(!clean(v,512))return false;if(path_ok(v))return true;return match(v,/^(account:|exit:[0-9]{1,3}|copy:[A-Za-z0-9_.,:-]*|deliver:[A-Za-z0-9_./,:=-]*|spam(-edit)?:[A-Za-z0-9_.:\[\]-]+)$/s)!=null;}
function field_ok(f,v){if(v==null||v=='')return true;
 if(index(['ips','list','programs','argv'],f.kind)>=0){let values=f.kind=='argv'?words(v):list(v);if(length(values)>(f.kind=='argv'?64:16))return false;let bytes=0;for(let x in values){if(!clean(x,f.kind=='argv'?1024:512))return false;bytes+=length(x);if(f.kind=='argv'&&bytes>8192)return false;if(f.kind=='ips'&&!ip_ok(x)||f.kind=='programs'&&!program_ok(x))return false;}return true;}
 if(!clean(v,1024))return false;
 if(f.kind=='bool')return index(['0','1'],v)>=0;
 if(f.kind=='mode')return index(['server','proxy','client','cmdline'],v)>=0;
 if(f.kind=='port')return match(v,/^[0-9]{1,5}$/s)!=null&&+v>0&&+v<=65535;
 if(f.kind=='file')return path_ok(v);
 if(f.kind=='ca')return v=='<default>'||path_ok(v);
 if(f.kind=='directory')return directory_ok(v);
 if(f.kind=='endpoint')return endpoint_ok(v);
 if(f.kind=='host')return host_ok(v);
 if(f.kind=='ip')return ip_ok(v);
 if(f.kind=='program')return program_ok(v);
 return true;
}
const BOOLS=['forward','forward-on-disconnect','dont-serve','no-smtp','pop','pop-by-name','pop-no-delete','server-tls','server-tls-connection','server-tls-required','client-tls','client-tls-connection','client-tls-required','forward-to-all','forward-to-some','immediate','remote-clients','anonymous','verbose','log-time','log-address','admin-terminate'];
const VALUES={'port':'port','pop-port':'port','admin':'port','forward-to':'endpoint','spool-dir':'directory','delivery-dir':'directory','domain':'host','client-interface':'ip','server-auth':'file','client-auth':'file','pop-auth':'file','server-tls-certificate':'file','client-tls-certificate':'file','server-tls-verify':'ca','client-tls-verify':'ca','filter':'program','client-filter':'program','address-verifier':'program','dnsbl':'text','interface':'interfaces','server-auth-config':'text','client-auth-config':'text','server-smtp-config':'text','client-smtp-config':'text','tls-config':'text','client-tls-server-name':'host','client-tls-verify-name':'host','log-format':'text','connection-timeout':'time','idle-timeout':'time','response-timeout':'time','prompt-timeout':'time','filter-timeout':'time','poll':'time','size':'size'};
const REPEAT=['filter','client-filter','dnsbl','interface','server-tls-certificate','client-tls-certificate'];
function option_ok(key,value){let kind=VALUES[key];if(!kind||!clean(value,1024))return false;if(kind=='time')return match(value,/^[0-9]{1,5}$/s)!=null&&+value<=86400;if(kind=='size')return length(value)<=10&&match(value,/^[0-9]+$/s)!=null&&+value<=1073741824;if(kind=='interfaces'){for(let x in split(value,',')){let p=split(x,'=');if(length(p)==2){if(index(['smtp','pop','admin'],p[0])<0||!ip_ok(p[1]))return false;}else if(length(p)!=1||!ip_ok(p[0]))return false;}return true;}return field_ok({kind},value)&&length(value)>0;}
function extra(v){let args=words(v),out=[];if(length(args)>128)return null;for(let i=0;i<length(args);i++){let token=args[i];if(!clean(token,1024)||substr(token,0,2)!='--')return null;let pair=split(substr(token,2),'='),key=shift(pair),value=length(pair)?join('=',pair):null;
 if(index(['no-daemon','log','no-syslog'],key)>=0){if(value!=null)return null;continue;}
 if(key=='as-server'){if(value!=null)return null;continue;}
 if(key=='as-proxy'||key=='as-client'){value??=args[++i];if(!endpoint_ok(value))return null;push(out,[key=='as-client'?'dont-serve':'forward-on-disconnect',true]);if(key=='as-client')push(out,['forward',true]);push(out,['forward-to',value]);continue;}
 if(index(BOOLS,key)>=0){if(value!=null)return null;push(out,[key,true]);continue;}
 value??=args[++i];if(!option_ok(key,value))return null;push(out,[key,value]);
 }return out;}
function arguments_(s){if(!name_ok(s['.name'])||index(['server','proxy','client','cmdline'],s.mode??'server')<0)return null;let options={},mode=s.mode??'server';
 function add(key,value){if(value==null||value==='')return;if(index(REPEAT,key)>=0){options[key]??=[];push(options[key],value);}else options[key]=[value];}
 if(mode!='cmdline'){
  if(mode=='proxy'){if(!endpoint_ok(s.smarthost))return null;add('forward-on-disconnect',true);add('forward-to',s.smarthost);}
  if(mode=='client'){if(!endpoint_ok(s.smarthost))return null;add('dont-serve',true);add('forward',true);add('forward-to',s.smarthost);}
  for(let key in ['port','domain','address_verifier','spool_dir','delivery_dir','server_auth','server_tls_verify','client_auth','client_tls_verify','smtp_client_interface','pop_port','pop_auth'])if(s[key]!=null&&s[key]!='')add(key=='smtp_client_interface'?'client-interface':replace(key,/_/gs,'-'),s[key]);
  for(let key in ['remote_clients','anonymous','server_tls','server_tls_required','client_tls','client_tls_required','pop','pop_by_name'])if(s[key]=='1')add(replace(key,/_/gs,'-'),true);
  for(let side in ['server','client'])for(let part in ['key','certificate'])if(s[side+'_tls_'+part])add(side+'-tls-certificate',s[side+'_tls_'+part]);
  for(let key in ['filter','client_filter','dnsbl'])for(let value in list(s[key]))add(replace(key,/_/gs,'-'),value);
  for(let side in ['smtp','pop'])for(let value in list(s[side+'_server_interface']))add('interface',side+'='+value);
 }
 let extras=extra(s.extra_cmdline);if(extras==null)return null;for(let pair in extras)add(pair[0],pair[1]);
 if((options['client-tls']||options['client-tls-connection'])&&!options['client-tls-verify'])add('client-tls-verify','<default>');
 if(options['client-tls-required']&&!options['client-tls']&&!options['client-tls-connection'])return null;
 if(options['server-tls-required']&&!options['server-tls']&&!options['server-tls-connection'])return null;
 if((options['server-tls']||options['server-tls-connection'])&&!options['server-tls-certificate'])return null;
 for(let key in ['server-tls-certificate','client-tls-certificate'])if(length(options[key]??[])>2)return null;
 let argv=['--no-daemon','--log','--no-syslog'];for(let key,values in options)for(let value in values){if(value===true)push(argv,'--'+key);else{if(!option_ok(key,value))return null;push(argv,'--'+key,value);}}
 return argv;
}
export {fields,roles,name_ok,path_ok,directory_ok,ip_ok,host_ok,endpoint_ok,words,list,clean,program_ok,field_ok,BOOLS,VALUES,REPEAT,option_ok,extra,arguments_};
