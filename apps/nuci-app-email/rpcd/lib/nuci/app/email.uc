// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lstat,stat,readfile,mkdir,open,chmod,chown,opendir,unlink} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {fields,roles,name_ok,path_ok,directory_ok,field_ok,list,arguments_,VALUES} from 'nuci.app.email-spec';
import {uid,daemon_group,private_dir,write,files,metadata} from 'nuci.app.email-files';
const RUNTIME='/tmp/nuci-email-runtime';
function field(key){for(let f in fields)if(f.key==key)return f;return null;}
function program_safe(ctx,value){if(substr(value,0,1)!='/')return true;let c=context(ctx),s=stat(c.root+value);return s?.type=='file'&&s.uid==uid(c)&&!s.perm.group_write&&!s.perm.other_write&&(s.perm.owner_exec||s.perm.group_exec||s.perm.other_exec);}
function section_valid(ctx,s){if(!name_ok(s['.name'])||!field_ok(field('enabled'),s.enabled)||!field_ok(field('mode'),s.mode))return false;if(s.enabled!='1')return true;
 for(let f in fields)if(!field_ok(f,s[f.key]))return false;
 let args=arguments_(s),certs={};if(!args)return false;
 for(let i=0;i<length(args);i++){let key=substr(args[i],2),kind=VALUES[key];if(!kind)continue;let value=args[++i];if(kind=='file'||kind=='ca'){let is_private=index(['server-auth','client-auth','pop-auth'],key)>=0||index(key,'certificate')>=0&&!(certs[key]??0),m=metadata(ctx,value,is_private);if(!m.present||is_private&&!m.private||kind=='file'&&stat(context(ctx).root+value)?.type!='file')return false;if(index(key,'certificate')>=0)certs[key]=(certs[key]??0)+1;}if(kind=='program'&&!program_safe(ctx,value))return false;}
 for(let key in ['server_tls_key','client_tls_key'])if(s[key]&&!metadata(ctx,s[key],true).private)return false;
 return true;
}
function config_valid(ctx){let c=context(ctx),valid=true,count=0;c.uci?.foreach('emailrelay','emailrelay',s=>{if(++count>16||!section_valid(c,s))valid=false;});return valid;}
function ensure_directory(ctx,path){let c=context(ctx);if(!directory_ok(path))return false;let parts=split(path,'/'),current='';for(let part in parts){if(!part)continue;current+='/'+part;let s=stat(c.root+current);if(s){if(s.type!='directory')return false;continue;}if(!mkdir(c.root+current,488)||!chmod(c.root+current,488))return false;if(!c.root&&!chown(c.root+current,0,daemon_group(c)))return false;}let final=stat(c.root+path);return final?.type=='directory'&&!final.perm.other_write;}
function prepare(ctx){let c=context(ctx);if(!config_valid(c)||!private_dir(c,RUNTIME))return false;let valid=true;
 c.uci?.foreach('emailrelay','emailrelay',s=>{if(s.enabled!='1'||!valid)return;let args=arguments_(s),spool='/var/spool/emailrelay',delivery='/var/spool/emailrelay/in';for(let i=0;i<length(args);i++){if(args[i]=='--spool-dir')spool=args[i+1];if(args[i]=='--delivery-dir')delivery=args[i+1];}if(!ensure_directory(c,spool)||!ensure_directory(c,delivery)){valid=false;return;}if(!write(c.root+RUNTIME+'/'+s['.name']+'.args',join('\n',args)+'\n'))valid=false;});return valid;
}
function queue(ctx,path,budget){let c=context(ctx),remaining=budget??{left:1024},out={queued:0,failed:0,busy:0,bytes:0,truncated:false},scanned=0,dirs=0;if(!directory_ok(path))return out;
 function scan(dir,depth){let d=opendir(c.root+dir);if(!d)return;let name;while((name=d.read())!=null){if(name=='.'||name=='..')continue;if(++scanned>1024||remaining.left--<=0){out.truncated=true;break;}let s=lstat(c.root+dir+'/'+name);if(s?.type=='directory'&&depth==0){if(++dirs<=64)scan(dir+'/'+name,1);else out.truncated=true;}if(s?.type!='file')continue;if(match(name,/\.envelope$/s))out.queued++;else if(match(name,/\.envelope\.bad$/s))out.failed++;else if(match(name,/\.envelope\.busy$/s))out.busy++;else if(match(name,/\.content$/s))out.bytes+=s.size;}d.close();}
 scan(path,0);return out;
}
function status(ctx){let c=context(ctx),svc=c.ubus?.call('service','list',{name:'nuci-emailrelay'})?.['nuci-emailrelay'],instances=[],running=false,count=0,budget={left:1024};
 for(let k,v in svc?.instances??{})if(v.running){running=true;count++;}
 c.uci?.foreach('emailrelay','emailrelay',s=>{if(length(instances)>=16)return;let named=svc?.instances?.[s['.name']],credentials={};for(let key in roles)credentials[key]=metadata(c,s[key],index(key,'_auth')>=0||match(key,/_key$/s)!=null);push(instances,{name:s['.name'],enabled:s.enabled=='1',mode:s.mode??'server',running:!!named?.running,exit_code:type(named?.exit_code)=='int'?named.exit_code:null,config_valid:section_valid(c,s),queue:queue(c,s.spool_dir??'/var/spool/emailrelay',budget),files:credentials});});
 let version=c.run(['/usr/bin/emailrelay','--version'])??'',m=match(version,/E-MailRelay V([^\r\n]+)/s),j=job_status(c,'email');
 return {running,running_instances:count,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]nuci-emailrelay')??[])>0,version:m?substr(m[1],0,64):'',tls:index(lc(version),'openssl')>=0||index(lc(version),'mbedtls')>=0,config_valid:config_valid(c),instances,managed_files:length(files(c)),job:{running:j.running,rc:j.rc}};
}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);if(index(['start','restart'],action)>=0&&!config_valid(c))return STATUS.INVALID_ARGUMENT;return start(c,'email',['/etc/init.d/nuci-emailrelay',action]);}
export {RUNTIME,field,program_safe,section_valid,config_valid,ensure_directory,prepare,queue,status,service};
