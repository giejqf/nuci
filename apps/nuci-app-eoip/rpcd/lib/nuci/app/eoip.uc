// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob,lstat,readfile,writefile,mkdir,chmod,readlink} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
const DIR='/tmp/nuci-eoip',CONF=DIR+'/nuci-eoip.cfg',PID='/var/run/eoip-nuci-eoip.cfg',NATIVE_CONF='/etc/eoip.cfg',NATIVE_PID='/var/run/eoip-eoip.cfg';
function uint(v,min_,max_){return type(v)=='string'&&match(v,/^(0|[1-9][0-9]*)$/s)!=null&&length(v)<=10&&+v>=min_&&+v<=max_;}
function ipv4(v){if(type(v)!='string')return false;let parts=split(v,'.');if(length(parts)!=4)return false;for(let x in parts)if(!uint(x,0,255))return false;return true;}
function vlans(v){return v==null||v==''?[]:type(v)=='array'?v:[v];}
function device(s){return uint(s.name,0,9999999999)?'zeoip'+s.name:null;}
function valid(s){if(length(s['.name']??'')>64||!match(s['.name']??'',/^[A-Za-z0-9_]+$/s)||s.enabled!=null&&index(['0','1'],s.enabled)<0||s.dynamic!=null&&index(['0','1'],s.dynamic)<0)return false;
 if(s.enabled!='1')return true;let dev=device(s);if(!dev||length(dev)>15||!uint(s.idtun,1,65535)||!ipv4(s.dst))return false;let seen={},v=vlans(s.vlan);if(length(v)>32)return false;for(let id in v){if(!uint(id,1,4094)||length(dev+'.'+id)>15||seen[id])return false;seen[id]=true;}return true;
}
function sections(ctx){let rows=[];context(ctx).uci?.foreach('eoip','eoip',s=>push(rows,s));return rows;}
function config_valid(ctx){let names={},ids={},count=0,total=0;for(let s in sections(ctx)){if(++count>16||!valid(s))return false;if(s.enabled!='1')continue;if(names[s.name]||ids[s.idtun])return false;names[s.name]=true;ids[s.idtun]=true;total+=length(vlans(s.vlan));}return total<=64;}
function enabled(ctx){return filter(sections(ctx),s=>s.enabled=='1');}
function render(ctx){if(!config_valid(ctx))return null;return join('\n',map(enabled(ctx),s=>'['+device(s)+']\nid='+s.idtun+'\ndst='+s.dst+'\ndynamic='+(s.dynamic??'0')+'\n'));}
function prepare(ctx){let c=context(ctx),ini=render(c);if(ini==null)return false;let st=lstat(c.root+DIR);if(st&&(st.type!='directory'||st.uid!=(c.root?lstat(c.root)?.uid:0)||st.perm.group_write||st.perm.other_write))return false;if(!st&&!mkdir(c.root+DIR,448))return false;if(lstat(c.root+CONF)?.type=='link')return false;return writefile(c.root+CONF,ini)==length(ini)&&!!chmod(c.root+CONF,384);}
function identity(ctx,native_){let c=context(ctx),pid=trim(readfile(c.root+(native_?NATIVE_PID:PID))??'');if(!uint(pid,2,2147483647))return null;let cmd=split(readfile(c.root+'/proc/'+pid+'/cmdline')??'','\u0000');if(length(cmd)!=3||cmd[0]!='/usr/bin/eoip'||cmd[1]!=(native_?NATIVE_CONF:CONF)||cmd[2]!=''||readlink(c.root+'/proc/'+pid+'/exe')!='/usr/bin/eoip')return null;let raw=readfile(c.root+'/proc/'+pid+'/stat')??'',pos=index(raw,') ');if(pos<0)return null;let values=split(substr(raw,pos+2),' '),stamp=values[19];if(!match(stamp??'',/^[0-9]+$/s)||index(['Z','X'],values[0])>=0)return null;return {pid,stamp};}
function alive(ctx,pid,stamp){let own=identity(ctx,false);return own!=null&&own.pid==pid&&own.stamp==stamp;}
function collision_free(ctx){let c=context(ctx);for(let s in enabled(c))if(lstat(c.root+'/sys/class/net/'+device(s)))return false;return true;}
function configure_vlans(ctx){let c=context(ctx);if(!config_valid(c))return false;for(let s in enabled(c)){let dev=device(s);if(!lstat(c.root+'/sys/class/net/'+dev))return false;for(let id in vlans(s.vlan)){let name=dev+'.'+id;if(lstat(c.root+'/sys/class/net/'+name)||c.spawn(['/sbin/ip','link','add','link',dev,'name',name,'type','vlan','id',id])||c.spawn(['/sbin/ip','link','set','dev',name,'up']))return false;}}return true;}
function count(c,path){let raw=trim(readfile(c.root+path)??'');return length(raw)<=24&&match(raw,/^[0-9]+$/s)?min(+raw,9007199254740991):null;}
function link(ctx,name){let c=context(ctx),path='/sys/class/net/'+name;return {name,present:lstat(c.root+path)!=null,state:substr(trim(readfile(c.root+path+'/operstate')??''),0,32),rx:count(c,path+'/statistics/rx_packets'),tx:count(c,path+'/statistics/tx_packets'),rx_bytes:count(c,path+'/statistics/rx_bytes'),tx_bytes:count(c,path+'/statistics/tx_bytes')};}
function status(ctx){let c=context(ctx),svc=c.ubus?.call('service','list',{name:'nuci-eoip'})?.['nuci-eoip'],controller=false;for(let k,v in svc?.instances??{})if(v.running)controller=true;let tunnels=[],budget=64;for(let s in slice(sections(c),0,16)){let dev=device(s),safe=valid(s),v=dev?slice(filter(vlans(s.vlan),id=>uint(id,1,4094)&&length(dev+'.'+id)<=15),0,min(32,budget)):[];budget-=length(v);push(tunnels,{name:s['.name'],enabled:s.enabled=='1',valid:safe,id:uint(s.idtun,1,65535)?s.idtun:'',destination:ipv4(s.dst)?s.dst:'',dynamic:s.dynamic=='1',device:dev?link(c,dev):null,vlans:map(v,id=>link(c,dev+'.'+id))});}let j=job_status(c,'eoip');return {running:identity(c,false)!=null,controller_running:controller,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]nuci-eoip')??[])>0,tun_available:lstat(c.root+'/dev/net/tun')!=null,config_valid:config_valid(c),tunnels,job:{running:j.running,rc:j.rc}};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);if(index(['start','restart'],action)>=0&&!config_valid(c))return STATUS.INVALID_ARGUMENT;return start(c,'eoip',['/etc/init.d/nuci-eoip',action]);}
function report(ctx){let out=context(ctx).run(['/sbin/logread','-e','eoip','-l','80'])??'';return {text:substr(out,-32768),truncated:length(out)>32768};}
export {DIR,CONF,PID,NATIVE_CONF,NATIVE_PID,uint,ipv4,vlans,device,valid,sections,config_valid,enabled,render,prepare,identity,alive,collision_free,configure_vlans,link,status,service,report};
