// SPDX-License-Identifier: Apache-2.0
'use strict';
import {lstat,readlink,readfile,writefile,chmod,glob,unlink,rmdir} from 'fs';
import {cursor} from 'uci';
import {connect} from 'ubus';
import {HOME,secure,engine,foreign,issues,private_write} from 'nuci.app.basicstation';
const bus=connect(),ctx={uci:cursor(),ubus:bus},native='/etc/init.d/basicstation',adapter='/etc/init.d/nuci-basicstation',state=HOME+'/native-boot';
function run(argv){return system(argv)==0;}
function wait_dead(pid){for(let n=0;n<12&&lstat('/proc/'+pid);n++)run(['/bin/sleep','1']);return !lstat('/proc/'+pid);}
// Installing or upgrading the basicstation package starts the stock service again.
function retire_native(){let former=engine(ctx,'basicstation');return run([native,'disable'])&&(!former.present||run([native,'stop'])&&(!former.pid||wait_dead(former.pid)));}
if(ARGV[0]=='prepare')exit(!engine(ctx,'basicstation').present&&!foreign(ctx)&&!length(issues(ctx))&&secure(ctx)?0:2);
if(ARGV[0]=='service'){
 let action=ARGV[1];if(index(['start','stop','restart','enable','disable'],action)<0)exit(2);
 if(index(['start','restart'],action)>=0){if(foreign(ctx)||length(issues(ctx)))exit(2);if(!retire_native())exit(9);}
 exit(run([adapter,action])?0:9);
}
if(index(['adopt','remove'],ARGV[0])<0)exit(2);
if(lstat(state)?.type=='link'||lstat(adapter)?.type=='link')exit(2);
if(ARGV[0]=='remove'){
 if(!lstat(state))exit(0);let current=engine(ctx,'nuci-basicstation');
 if(!run([adapter,'stop'])||!run([adapter,'disable'])||current.pid&&!wait_dead(current.pid))exit(9);
 if(!run([native,trim(readfile(state)??'')=='1'?'enable':'disable']))exit(9);
 if(current.running&&!run([native,'start']))exit(9);
 unlink(adapter);unlink(state);rmdir(HOME);exit(0);
}
let first=lstat(state)==null,old=engine(ctx,'basicstation');if(foreign(ctx)||!old.valid||old.pid&&readlink('/proc/'+old.pid+'/exe')!='/usr/bin/station')exit(16);if(!secure(ctx))exit(2);
if(first){if(lstat(adapter))exit(2);if(!private_write(ctx,state,length(glob('/etc/rc.d/S[0-9][0-9]basicstation')??[])>0?'1\n':'0\n'))exit(9);if(!retire_native())exit(9);}
let source=readfile('/usr/share/nuci/basicstation/controller');if(!source||!writefile(adapter,source)||!chmod(adapter,493))exit(9);
if(first&&!run([adapter,trim(readfile(state)??'')=='1'?'enable':'disable']))exit(9);
if(first&&old.running&&!run([adapter,'start']))exit(9);
exit(0);
