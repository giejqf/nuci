// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,symlink,unlink,rmdir,writefile} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {id_ok,args_ok,path_ok,definition,status,run} from 'nuci.app.commands';
let root=mkdtemp('/tmp/nuci-commands-test-XXXXXX');for(let p in ['bin','tmp','tmp/nuci-jobs','tmp/nuci-jobs/commands-report'])mkdir(root+'/'+p,448);symlink('/bin/echo',root+'/bin/echo');
let data={nuci_commands:{report:{'.type':'command',executable:'/bin/echo',args:['fixed value'],timeout:'30',param:'1'}}},calls=[];
let ctx={root,file_stat:p=>({type:'file',uid:0,perm:{user_exec:true,group_write:false,other_write:false}}),uci:uci_stub(data),spawn:a=>{push(calls,a);return 0;}};
test('ID and argv grammar preserves literal shell punctuation and empty arguments',()=>{eq(id_ok('local_report'),true);for(let id in ['../other','a-b','UPPER',''])eq(id_ok(id),false);eq(args_ok(['','hello world','$(reboot);*']),true);for(let v in ['x',[1],['x\n'],['x\u0000']])eq(args_ok(v),false);let a=[];for(let i=0;i<33;i++)push(a,'x');eq(args_ok(a),false);});
test('executables are root-owned system files with no traversal',()=>{eq(path_ok('/bin/echo'),true);eq(path_ok('/etc/nuci/commands/report.sh'),true);for(let p in ['/tmp/program','/bin/../sbin/reboot','/bin/./echo','echo','/bin/echo;reboot'])eq(path_ok(p),false);eq(definition(ctx,'report').executable,'/bin/echo');eq(definition(ctx,'missing'),null);eq(definition({...ctx,file_stat:p=>null},'report'),null);eq(definition({...ctx,file_stat:p=>({type:'file',uid:1000,perm:{user_exec:true}})},'report'),null);eq(definition({...ctx,file_stat:p=>({type:'file',uid:0,perm:{user_exec:true,group_write:true}})},'report'),null);});
test('run accepts only configured IDs and passes fixed plus optional argv without shell parsing',()=>{run(ctx,'report',['$(touch /tmp/unsafe)',';']);eq(calls[0],[RUNNER,'commands-report','/usr/libexec/nuci/command','30','/bin/echo','fixed value','$(touch /tmp/unsafe)',';']);data.nuci_commands.report.param='0';eq(run(ctx,'report',['x']),6);data.nuci_commands.report.timeout='301';eq(run(ctx,'report',[]),2);data.nuci_commands.report.timeout=['1'];eq(run(ctx,'report',[]),2);data.nuci_commands.report.timeout='30';eq(run(ctx,'../other',[]),2);});
test('output is bounded and status omits executable arguments and job command metadata',()=>{let s='';for(let i=0;i<70000;i++)s+='a';writefile(root+'/tmp/nuci-jobs/commands-report/log',s);writefile(root+'/tmp/nuci-jobs/commands-report/cmd','secret args');writefile(root+'/tmp/nuci-jobs/commands-report/rc','1');let j=status(ctx,'report');eq(length(j.output),65536);eq(j.truncated,true);eq(j.rc,1);eq(j.command,null);eq(status(ctx,'../shadow'),2);});
for(let p in ['log','cmd','rc'])unlink(root+'/tmp/nuci-jobs/commands-report/'+p);unlink(root+'/bin/echo');for(let p in ['tmp/nuci-jobs/commands-report','tmp/nuci-jobs','tmp','bin'])rmdir(root+'/'+p);rmdir(root);done();
