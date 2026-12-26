// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,open,popen} from 'fs';
import {context,shell_quote} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
const INIT='/etc/init.d/nuci-crowdsec-firewall-bouncer';
const defaults={enabled:'0',api_url:'http://127.0.0.1:8080/',api_key:'',interface:['eth1'],ipv4:'1',ipv6:'1',filter_input:'1',filter_forward:'1',nuci_tls_verify:'1',update_frequency:'10s',priority:'4',deny_action:'drop',deny_log:'0',log_prefix:'crowdsec: ',log_level:'info',log_max_size:'100',log_max_backups:'3',log_max_age:'30',chain_name:'crowdsec-chain',chain6_name:'crowdsec6-chain',retry_initial_connect:'1'};
const booleans=['enabled','ipv4','ipv6','filter_input','filter_forward','nuci_tls_verify','deny_log','retry_initial_connect'];
function on(v){return index(['1','true','yes','on'],v)>=0;}
// Lengths are checked apart: a large repeat count makes a regex slow to compile.
function device_ok(v){return type(v)=='string'&&length(v)<=15&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;}
function name_ok(v){return type(v)=='string'&&length(v)<=32&&match(v,/^[A-Za-z_][A-Za-z0-9_]*$/s)!=null;}
function interfaces(v){return type(v)=='array'?v:type(v)=='string'?split(trim(v),/[[:space:]]+/s):[];}
function safe(v,max){return type(v)=='string'&&length(v)<=max&&index(v,'\u0000')<0&&!match(v,/[\r\n]/s);}
function duration(v){let m=type(v)=='string'?match(v,/^([0-9]+)(ms|s|m|h)$/s):null;if(!m)return false;let factor={ms:0.001,s:1,m:60,h:3600};let n=+m[1]*factor[m[2]];return n>=1&&n<=86400;}
function normalize(s){let out={};for(let k,v in defaults)out[k]=s[k]!=null&&s[k]!=''?s[k]:v;out.interface=interfaces(out.interface);return out;}
function valid(s){let v=normalize(s);for(let k in booleans)if(type(v[k])!='string'||index(['0','1','true','false','on','off','yes','no'],v[k])<0)return false;
 if(length(v.interface)<1||length(v.interface)>32)return false;for(let x in v.interface)if(!device_ok(x))return false;
 let u=safe(v.api_url,1024)?match(v.api_url,/^https?:\/\/(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9][A-Za-z0-9_.-]*)(:([0-9]{1,5}))?(\/[A-Za-z0-9_./%?=&+-]*)?$/s):null;if(!u||(u[3]!=null&&(+u[3]<1||+u[3]>65535)))return false;
 if(!safe(v.api_key,512)||(on(v.enabled)&&!length(v.api_key)))return false;
 if(!duration(v.update_frequency)||type(v.priority)!='string'||!match(v.priority,/^-?(0|[1-9][0-9]{0,2})$/s)||+v.priority< -300||+v.priority>300)return false;
 if(index(['drop','reject'],v.deny_action)<0||index(['trace','debug','info','warn','error'],v.log_level)<0)return false;
 if(!safe(v.log_prefix,64)||match(v.log_prefix,/["\\]/s))return false;
 for(let k in ['log_max_size','log_max_backups','log_max_age'])if(type(v[k])!='string'||!match(v[k],/^(0|[1-9][0-9]{0,3})$/s)||+v[k]>(k=='log_max_size'?4096:k=='log_max_backups'?100:3650))return false;
 for(let k in ['chain_name','chain6_name'])if(type(v[k])!='string'||length(v[k])>32||!match(v[k],/^[A-Za-z_][A-Za-z0-9_-]*$/s))return false;
 return !on(v.enabled)||((on(v.ipv4)||on(v.ipv6))&&(on(v.filter_input)||on(v.filter_forward)));
}
function sections(ctx){let out=[];context(ctx).uci?.foreach('crowdsec','bouncer',s=>push(out,s));return out;}
function config_valid(ctx){let all=sections(ctx),enabled=0;if(length(all)>32)return false;for(let s in all){if(!valid(s))return false;if(on(normalize(s).enabled))enabled++;}return enabled<=1;}
function yaml(s){if(!valid(s))return null;let v=normalize(s),hooks=[];if(on(v.filter_input))push(hooks,'input');if(on(v.filter_forward))push(hooks,'forward');let lines=['mode: nftables','log_mode: file','log_dir: /var/log/','log_compression: true'];
 for(let k in ['api_url','api_key','update_frequency','log_level','log_prefix'])push(lines,(k=='log_prefix'?'deny_log_prefix':k)+': '+sprintf('%J',v[k]));
 for(let k in ['log_max_size','log_max_backups','log_max_age'])push(lines,k+': '+v[k]);
 for(let k in ['retry_initial_connect','deny_log'])push(lines,k+': '+(on(v[k])?'true':'false'));
 push(lines,'insecure_skip_verify: '+(on(v.nuci_tls_verify)?'false':'true'),'disable_ipv4: '+(on(v.ipv4)?'false':'true'),'disable_ipv6: '+(on(v.ipv6)?'false':'true'),'deny_action: '+v.deny_action,'supported_decisions_types: [ban]','nftables:');
 for(let family in ['ipv4','ipv6'])push(lines,'  '+family+':','    enabled: '+(on(v[family])?'true':'false'),'    set-only: false','    table: '+(family=='ipv4'?'crowdsec':'crowdsec6'),'    chain: '+v[family=='ipv4'?'chain_name':'chain6_name'],'    priority: '+v.priority);
 push(lines,'nftables_hooks: '+sprintf('%J',hooks),'prometheus:','  enabled: false');return join('\n',lines)+'\n';
}
function parse_kernel(raw,family){let out={sets:[],counters:[],truncated:length(raw??'')>65536};if(out.truncated)return out;let doc=null;try{doc=json(raw??'');}catch(e){return out;}for(let n in doc?.nftables??[]){if(length(out.sets)+length(out.counters)>=256){out.truncated=true;break;}if(n.set?.family==family&&type(n.set.name)=='string')push(out.sets,{family,name:substr(n.set.name,0,128)});if(n.counter?.family==family&&type(n.counter.name)=='string'&&type(n.counter.packets)=='int'&&n.counter.packets>=0&&type(n.counter.bytes)=='int'&&n.counter.bytes>=0)push(out.counters,{family,name:substr(n.counter.name,0,128),packets:''+n.counter.packets,bytes:''+n.counter.bytes});}return out;}
function capture(ctx,argv){if(ctx?.run)return ctx.run(argv);let p=popen(join(' ',map(argv,shell_quote))+' 2>/dev/null','r');if(!p)return '';let out=p.read(65537)??'';p.close();return out;}
function status(ctx){let c=context(ctx),svc=c.ubus?.call('service','list',{name:'nuci-crowdsec-firewall-bouncer'})?.['nuci-crowdsec-firewall-bouncer'],running=false;for(let k,v in svc?.instances??{})if(v.running)running=true;let sets=[],counters=[],truncated=false;for(let pair in [['ip','crowdsec'],['ip6','crowdsec6']]){let out=parse_kernel(capture(ctx,['/usr/sbin/nft','-j','-t','list','table',pair[0],pair[1]]),pair[0]);push(sets,...out.sets);push(counters,...out.counters);truncated=truncated||out.truncated;}let j=job_status(c,'crowdsec-bouncer');return {running,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]nuci-crowdsec-firewall-bouncer')??[])>0,config_valid:config_valid(c),sets,counters,truncated,job:{running:j.running,rc:j.rc}};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'crowdsec-bouncer',[INIT,action]);}
export {defaults,on,device_ok,name_ok,duration,normalize,valid,sections,config_valid,yaml,parse_kernel,status,service};
