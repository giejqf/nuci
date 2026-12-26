// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lstat,open} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
import {schema} from 'nuci.app.chrony_schema';
// Lengths are checked apart: a large repeat count makes a regex slow to compile.
function name_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function ip6(v){if(type(v)!='string'||!match(v,/^[0-9A-Fa-f:]+$/s)||index(v,':::')>=0)return false;let p=split(v,'::');if(length(p)>2)return false;let n=0;for(let a in p)if(length(a))for(let g in split(a,':')){if(!match(g,/^[0-9A-Fa-f]{1,4}$/s))return false;n++;}return length(p)==2?n<8:n==8;}
function host_ok(v){if(type(v)!='string'||length(v)>253)return false;if(ip6(v))return true;if(match(v,/^[0-9.]+$/s)){let p=split(v,'.');if(length(p)!=4)return false;for(let n in p)if(!match(n,/^[0-9]{1,3}$/s)||+n>255)return false;return true;}let labels=split(replace(v,/\.$/s,''),'.');for(let label in labels)if(length(label)>63||!match(label,/^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/s))return false;return true;}
function scalar(v){return type(v)=='array'?join(' ',v):v;}
function field_ok(f,v){
 if(v==null||v=='')return f.key!='hostname';v=scalar(v);
 if(type(v)!='string'||length(v)>512||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(f.kind=='enum')return index(f.choices,v)>=0;
 if(f.kind=='int')return match(v,/^-?[0-9]+$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='float')return match(v,/^([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(f.kind=='samples')return match(v,/^(0|1|[4-9]|[1-5][0-9]|6[0-4])$/s)!=null;
 if(f.kind=='host')return host_ok(v);
 if(f.kind=='path')return match(v,/^\/[A-Za-z0-9_./-]+$/s)!=null&&index(v,'..')<0;
 if(f.kind=='interfaces'){let words=split(trim(v),/[[:space:]]+/s);if(length(words)>32)return false;for(let x in words)if(!name_ok(x))return false;return true;}
 return false;
}
function version(ctx){return substr(context(ctx).run(['/usr/sbin/chronyd','-v'])??'',0,512);}
function config_valid(ctx,nts){let c=context(ctx),count=0,ok=true;
 for(let k,fields in schema)c.uci?.foreach('chrony',k,s=>{if(++count>256){ok=false;return;}for(let f in fields)if(!field_ok(f,s[f.key]))ok=false;
 if(index(['server','pool','peer'],k)>=0){if(s.minpoll!=null&&s.minpoll!=''&&s.maxpoll!=null&&s.maxpoll!=''&&+s.minpoll>+s.maxpoll)ok=false;if(s.nts=='1'&&(!nts||k=='peer')&&s.disabled!='1')ok=false;}
 if(k=='makestep'&&!!s.threshold!=!!s.limit)ok=false;
 if(k=='smoothtime'&&!!s.maxppm!=!!s.maxwander)ok=false;
 });return ok;}
function num(v){if(type(v)!='string'||!match(v,/^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$/s))return null;let n=+v;return n>=-100000000000000&&n<=100000000000000?n:null;}
function text(v){return type(v)=='string'?substr(v,0,160):'';}
function csv(raw){let rows=[],truncated=length(raw??'')>262144;for(let line in split(substr(raw??'',0,262144),'\n')){if(!length(trim(line)))continue;if(length(rows)>=256){truncated=true;break;}push(rows,split(trim(line),','));}return {rows,truncated};}
function parse_tracking(raw){for(let p in csv(raw).rows)if(length(p)==14&&num(p[2])!=null)return {reference:text(p[0]),address:text(p[1]),stratum:num(p[2]),reference_time:num(p[3]),system_offset:num(p[4]),last_offset:num(p[5]),rms_offset:num(p[6]),frequency:num(p[7]),residual_frequency:num(p[8]),skew:num(p[9]),root_delay:num(p[10]),root_dispersion:num(p[11]),interval:num(p[12]),leap:text(p[13])};return null;}
function parse_sources(raw){let c=csv(raw),rows=[];for(let p in c.rows)if(length(p)==10&&index(['^','=','#'],p[0])>=0&&length(p[1])==1&&num(p[3])!=null)push(rows,{mode:text(p[0]),state:text(p[1]),address:text(p[2]),stratum:num(p[3]),poll:num(p[4]),reach:text(p[5]),last_rx:num(p[6]),offset:num(p[7]),measured_offset:num(p[8]),error:num(p[9])});return {rows,truncated:c.truncated};}
function parse_stats(raw){let c=csv(raw),rows=[];for(let p in c.rows)if(length(p)==8&&num(p[1])!=null)push(rows,{address:text(p[0]),samples:num(p[1]),runs:num(p[2]),span:num(p[3]),frequency:num(p[4]),skew:num(p[5]),offset:num(p[6]),stddev:num(p[7])});return {rows,truncated:c.truncated};}
function active(svc){for(let k,v in svc?.instances??{})if(v.running&&v.command?.[0]=='/usr/sbin/chronyd')return true;return false;}
function any_running(svc){for(let k,v in svc?.instances??{})if(v.running)return true;return false;}
// Interface names for the access list.
function networks(c){let out=[];c.uci?.foreach('network','interface',s=>{if(name_ok(s['.name'])&&length(out)<256)push(out,s['.name']);});return out;}
function services(c){return c.ubus?.call('service','list',{name:'chronyd'})?.chronyd;}
function report_command(c,command){return c.run(['/usr/bin/chronyc','-c','-h','/var/run/chrony/chronyd.sock','-m','timeout 100','retries 0',command])??'';}
function status(ctx){let c=context(ctx),running=active(services(c)),v=version(c),nts=index(v,'+NTS')>=0;
 let out={tracking:null,sources:[],stats:[],activity:[],truncated:false};
 if(running){out.tracking=parse_tracking(report_command(c,'tracking'));let s=parse_sources(report_command(c,'sources')),stats=parse_stats(report_command(c,'sourcestats'));out.sources=s.rows;out.stats=stats.rows;out.truncated=s.truncated||stats.truncated;for(let p in csv(report_command(c,'activity')).rows)if(length(p)==5){out.activity=map(p,num);break;}}
 return {...out,running,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]chronyd')??[])>0,sysntpd_running:any_running(c.ubus?.call('service','list',{name:'sysntpd'})?.sysntpd),nts,version:trim(v),config_valid:config_valid(c,nts),networks:networks(c),job:job_status(c,'chrony')};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable','stop-sysntpd'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);
 if(index(['start','restart'],action)>=0){if(!config_valid(c,index(version(c),'+NTS')>=0)||any_running(c.ubus?.call('service','list',{name:'sysntpd'})?.sysntpd))return STATUS.INVALID_ARGUMENT;}
 return start(c,'chrony',action=='stop-sysntpd'?['/etc/init.d/sysntpd','stop']:['/etc/init.d/chronyd',action]);}
function read_config(c){let p=c.root+'/var/etc/chrony.d/10-uci.conf';if(lstat(p)?.type!='file')return '';let f=open(p,'r');if(!f)return '';let s=f.read(32769)??'';f.close();return s;}
function report(ctx,kind){let c=context(ctx);if(index(['config','log'],kind)<0)return STATUS.INVALID_ARGUMENT;let out=kind=='config'?read_config(c):c.run(['/sbin/logread','-e','chronyd','-l','60'])??'';return {text:substr(out,0,32768),truncated:length(out)>32768};}
export {name_ok,host_ok,field_ok,config_valid,parse_tracking,parse_sources,parse_stats,status,service,report};
