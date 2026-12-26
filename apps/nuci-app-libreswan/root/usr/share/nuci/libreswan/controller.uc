// SPDX-License-Identifier: Apache-2.0
'use strict';
import {lstat,readlink,readfile,writefile,mkdir,chmod,glob,unlink,rmdir} from 'fs';
import {cursor} from 'uci';
import {connect} from 'ubus';
import {DIR,prepare,clear_runtime,engine,name_ok,net_name,normalized,issues} from 'nuci.app.libreswan';
const bus=connect(),ctx={uci:cursor(),ubus:bus},native='/etc/init.d/ipsec',adapter='/etc/init.d/nuci-libreswan',home='/etc/nuci-libreswan',state=home+'/enabled';
function active(name){return engine(ctx,name).running;}
function run(argv){return system(argv)==0;}
function ready(){let result=prepare(ctx);return result.ok;}
function wait_dead(pid){for(let n=0;n<12&&lstat('/proc/'+pid);n++)run(['/bin/sleep','1']);return !lstat('/proc/'+pid);}
function standard_owner(){let pid=trim(readfile('/var/run/pluto/pluto.pid')??'');return match(pid,/^[1-9][0-9]*$/s)&&readlink('/proc/'+pid+'/exe')=='/usr/libexec/ipsec/pluto'?+pid:null;}
if(ARGV[0]=='prepare')exit(ready()?0:2);
if(ARGV[0]=='reload'){
 if(!active('nuci-libreswan'))exit(0);
 let result=prepare(ctx);if(!result.ok)exit(2);if(!result.changed)exit(0);
 exit(run([adapter,'stop'])&&run([adapter,'start'])?0:9);
}
if(ARGV[0]=='service'){
 let action=ARGV[1];if(index(['start','stop','restart','enable','disable'],action)<0)exit(2);
 if(index(['start','restart'],action)>=0){if(standard_owner()!=null&&!active('nuci-libreswan'))exit(16);if(!ready())exit(2);}
 exit(run([adapter,action])?0:9);
}
if(ARGV[0]=='tunnel'){
 let action=ARGV[1],id=ARGV[2];if(index(['up','down'],action)<0||!name_ok(id)||!length(filter(normalized(ctx),r=>r.group=='tunnel'&&r.id==id))||!active('nuci-libreswan')||length(issues(ctx)))exit(2);
 if(action=='up'&&!run(['/usr/sbin/ipsec','auto','--config',DIR+'/ipsec.conf','--add',id]))exit(9);
 exit(run(['/usr/sbin/ipsec','auto','--config',DIR+'/ipsec.conf','--'+action,id])?0:9);
}
if(ARGV[0]=='network'){
 if(!active('nuci-libreswan'))exit(0);let iface=ARGV[1];if(!net_name(iface))exit(2);let rows=normalized(ctx);if(!length(filter(rows,r=>r.left_interface==iface||r.listen_interface==iface)))exit(0);
 let result=prepare(ctx);if(!result.ok)exit(2);if(!result.changed)exit(0);exit(run([adapter,'stop'])&&run([adapter,'start'])?0:9);
}
if(index(['adopt','remove'],ARGV[0])<0)exit(2);
if(lstat(home)?.type=='link'||lstat(state)?.type=='link'||lstat(adapter)?.type=='link')exit(2);
if(ARGV[0]=='remove'){
 if(!lstat(state))exit(0);let current=engine(ctx,'nuci-libreswan'),running=current.running;
 if(!run([adapter,'stop'])||!run([adapter,'disable'])||current.pid&&!wait_dead(current.pid))exit(9);
 if(!run([native,trim(readfile(state)??'')=='1'?'enable':'disable']))exit(9);
 if(running&&!run([native,'start']))exit(9);
 unlink(adapter);unlink(state);rmdir(home);if(!clear_runtime(ctx))exit(9);exit(0);
}
let first=lstat(state)==null,former=engine(ctx,'ipsec'),current=engine(ctx,'nuci-libreswan');
if(first&&standard_owner()!=null&&!former.running)exit(16);
if(former.pid&&readlink('/proc/'+former.pid+'/exe')!='/usr/libexec/ipsec/pluto')exit(16);
if(!ready())exit(2);
if(first){
 if(lstat(adapter))exit(2);if(!lstat(home)&&!mkdir(home,448))exit(9);chmod(home,448);
 if(!writefile(state,length(glob('/etc/rc.d/S[0-9][0-9]ipsec')??[])>0?'1\n':'0\n'))exit(9);chmod(state,384);
 if(!run([native,'disable']))exit(9);if(former.running&&(!run([native,'stop'])||!wait_dead(former.pid)))exit(9);
}
let controller=readfile('/usr/share/nuci/libreswan/controller');if(!controller||!writefile(adapter,controller)||!chmod(adapter,493))exit(9);
if(first&&!run([adapter,trim(readfile(state)??'')=='1'?'enable':'disable']))exit(9);
if(first&&former.running&&!run([adapter,'start']))exit(9);
exit(0);
