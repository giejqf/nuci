// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lsdir,lstat,open} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {schema} from 'nuci.app.clamav_schema';
const IDS=['clamav','freshclam','clamav-milter'];
const CONTROLLERS={clamav:'nuci-clamav',freshclam:'nuci-freshclam','clamav-milter':'clamav-milter'};
const SECTIONS={clamav:'clamav',freshclam:'freshclam','clamav-milter':'clamav_milter'};
const CONFIG_KEYS={clamav:'clamd_config_file',freshclam:'freshclam_config_file','clamav-milter':'clamav_milter_config_file'};
function truth(v){return index(['yes','true','1'],lc(''+v))>=0;}
function path_ok(v){if(type(v)!='string'||length(v)>240||!match(v,/^\/[A-Za-z0-9_./-]+$/s)||index(v,'//')>=0)return false;for(let p in split(v,'/'))if(p=='.'||p=='..')return false;return true;}
function ip6(v){if(type(v)!='string'||!match(v,/^[0-9A-Fa-f:]+$/s)||index(v,':::')>=0)return false;let p=split(v,'::'),n=0;if(length(p)>2)return false;for(let a in p)if(length(a))for(let g in split(a,':')){if(!match(g,/^[0-9A-Fa-f]{1,4}$/s))return false;n++;}return length(p)==2?n<8:n==8;}
function ip4(v){let p=split(v,'.');if(length(p)!=4)return false;for(let n in p)if(!match(n,/^(0|[1-9][0-9]{0,2})$/s)||+n>255)return false;return true;}
function host_ok(v){if(type(v)!='string'||length(v)>253||v=='')return false;if(ip6(v))return true;if(match(v,/^[0-9.]+$/s))return ip4(v);for(let p in split(replace(v,/\.$/s,''),'.'))if(length(p)>63||!match(p,/^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/s))return false;return true;}
function url_ok(v){if(type(v)!='string'||length(v)>512)return false;if(substr(v,0,7)=='file://')return path_ok(substr(v,7));if(!match(v,/^[!-~]+$/s)||index(v,'#')>=0)return false;let m=match(v,/^(https?|ftps?):\/\/(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9_.-]+)(:([0-9]{1,5}))?(\/.*)?$/s);if(!m)return false;let h=m[2];if(substr(h,0,1)=='[')h=substr(h,1,length(h)-2);return host_ok(h)&&(!m[4]||(+m[4]>=1&&+m[4]<=65535));}
function field_ok(f,v){if(v==null||v=='')return !f.required;if(type(v)!='string'||length(v)>512||index(v,'\u0000')>=0||match(v,/[\r\n\t]/s))return false;
 if(f.kind=='bool')return index(['yes','no','true','false','1','0'],lc(v))>=0;
 if(f.kind=='enum'){for(let c in f.choices)if(lc(c)==lc(v))return true;return false;}
 if(f.kind=='uint')return match(v,/^[0-9]+$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='path')return path_ok(v);
 if(f.kind=='config')return path_ok(v)&&substr(v,0,12)=='/etc/clamav/'&&match(v,/\.conf$/s)!=null;
 if(f.kind=='user')return length(v)<=32&&match(v,/^[a-z_][a-z0-9_-]*$/s)!=null;
 if(f.kind=='host')return host_ok(v);
 if(f.kind=='ip')return ip4(v)||ip6(v);
 if(f.kind=='url')return url_ok(v);
 if(f.kind=='database')return length(v)<=64&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;
 if(f.kind=='mode')return match(v,/^[0-7]{3,4}$/s)!=null;
 if(f.kind=='size'){let m=match(v,/^([0-9]+)([KMGkmg]?)$/s);if(!m)return false;let s=uc(m[2]??''),factor=s=='K'?1024:s=='M'?1048576:s=='G'?1073741824:1;return +m[1]*factor<=2147483647;}
 if(f.kind=='milterSocket'){if(substr(v,0,1)=='/'||match(v,/^(unix|local):/s))return path_ok(replace(v,/^(unix|local):/s,''));let m=match(v,/^inet6?:([0-9]{1,5})(@([A-Za-z0-9_.:-]+))?$/s);return !!m&&+m[1]>=1&&+m[1]<=65535&&(!m[3]||host_ok(m[3]));}
 if(f.kind=='clamdSocket'){if(substr(v,0,5)=='unix:')return path_ok(substr(v,5));if(substr(v,0,4)!='tcp:')return false;let rest=substr(v,4);if(host_ok(rest))return true;let m=match(rest,/^(.*):([0-9]{1,5})$/s);return !!m&&host_ok(m[1])&&+m[2]>=1&&+m[2]<=65535;}
 return f.kind=='text'&&length(v)<=240;
}
function settings(ctx,id){let c=context(ctx),out={};for(let f in schema[id]??[])out[f.key]=c.uci?.get(id,SECTIONS[id],f.key);return out;}
function config_valid(ctx,id){if(index(IDS,id)<0)return false;let c=context(ctx),s=settings(c,id);for(let f in schema[id])if(!field_ok(f,s[f.key]))return false;
 if(id=='clamav'){if(!s.LocalSocket&&!s.TCPSocket)return false;if(s.TCPSocket&&!s.TCPAddr)return false;if(s.StreamMinPort&&s.StreamMaxPort&&+s.StreamMinPort>+s.StreamMaxPort)return false;}
 if(id=='freshclam'){if(!s.DatabaseMirror&&!s.PrivateMirror)return false;if(truth(s.nuci_custom_only)&&!s.DatabaseCustomURL)return false;}
 if(id=='clamav-milter'&&!truth(c.uci?.get(id,SECTIONS[id],'Foreground')))return false;
 return true;
}
function state(c,id){let svc=c.ubus?.call('service','list',{name:CONTROLLERS[id]})?.[CONTROLLERS[id]],running=false,pid=null;for(let k,v in svc?.instances??{})if(v.running){running=true;pid=v.pid??null;}return {id,running,pid,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]'+CONTROLLERS[id])??[])>0,valid:config_valid(c,id)};}
function databases(c){let path=c.uci?.get('clamav','clamav','DatabaseDirectory'),files=[],truncated=false;if(!path_ok(path))return {directory:null,files,truncated};let dir=c.root+path;if(lstat(dir)?.type=='directory')for(let name in sort(lsdir(dir)??[])){if(!match(name,/^[A-Za-z0-9_.-]+\.(cvd|cld|hdb|ndb|ldb|cbc|cud|yara|yar)$/s))continue;if(length(files)>=128){truncated=true;break;}let st=lstat(dir+'/'+name);if(st?.type=='file')push(files,{name,size:st.size,mtime:st.mtime});}return {directory:path,files,truncated};}
function status(ctx){let c=context(ctx),services=map(IDS,id=>state(c,id));return {services,databases:databases(c),custom_only:truth(c.uci?.get('freshclam','freshclam','nuci_custom_only')),job:job_status(c,'clamav-service'),scan_job:job_status(c,'clamav-scan'),update_job:job_status(c,'clamav-update')};}
function service(ctx,id,action){if(index(IDS,id)<0||index(['start','stop','restart','enable','disable','ping','reload-database'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);
 if(index(['ping','reload-database'],action)>=0){if(id!='clamav'||!state(c,id).running)return STATUS.INVALID_ARGUMENT;return start(c,'clamav-service',['/usr/sbin/clamdscan','-c','/tmp/clamav/clamd.conf',action=='ping'?'--ping=10:1':'--reload']);}
 if(index(['start','restart'],action)>=0&&!config_valid(c,id))return STATUS.INVALID_ARGUMENT;
 return start(c,'clamav-service',['/etc/init.d/'+CONTROLLERS[id],action]);}
function scan_path_ok(ctx,path){if(!path_ok(path)||!match(path,/^\/(mnt|media|tmp)\//s)||match(path,/^\/tmp\/nuci-jobs(\/|$)/s))return false;let c=context(ctx),parts=split(path,'/'),at='';for(let i=1;i<length(parts);i++){if(parts[i]=='')continue;at+='/'+parts[i];let st=lstat(c.root+at);if(i<length(parts)-1){if(st?.type!='directory')return false;}else if(st?.type!='file'&&st?.type!='directory')return false;}return true;}
function scan(ctx,path){let c=context(ctx);if(!scan_path_ok(c,path)||!state(c,'clamav').running)return STATUS.INVALID_ARGUMENT;return start(c,'clamav-scan',['/usr/sbin/clamdscan','-c','/tmp/clamav/clamd.conf','--fdpass','--no-summary','--stdout',path]);}
function build_update(ctx){let c=context(ctx);if(!config_valid(c,'freshclam'))return null;let s=settings(c,'freshclam'),lines=[];for(let f in schema.freshclam){if(index(['freshclam_config_file','nuci_custom_only'],f.key)>=0||s[f.key]==null||s[f.key]=='')continue;push(lines,f.key+' '+s[f.key]);}return {text:join('\n',lines)+'\n',custom:truth(s.nuci_custom_only)};}
function update(ctx){let c=context(ctx);if(!config_valid(c,'freshclam')||state(c,'freshclam').running)return STATUS.INVALID_ARGUMENT;return start(c,'clamav-update',['/usr/libexec/nuci/clamav-update']);}
function bounded(path){if(lstat(path)?.type!='file')return '';let f=open(path,'r');if(!f)return '';let s=f.read(32769)??'';f.close();return s;}
function report(ctx,id,kind){if(index(IDS,id)<0||index(['config','log'],kind)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx),s=settings(c,id),out='';if(kind=='config'){let p=s[CONFIG_KEYS[id]];if(!field_ok({kind:'config',required:true},p))return STATUS.INVALID_ARGUMENT;out=bounded(c.root+p);}else out=c.run(['/sbin/logread','-e',id=='clamav'?'clamd':id,'-l','60'])??'';return {text:substr(out,0,32768),truncated:length(out)>32768};}
export {IDS,SECTIONS,CONFIG_KEYS,truth,path_ok,host_ok,url_ok,field_ok,settings,config_valid,scan_path_ok,build_update,status,service,scan,update,report};
