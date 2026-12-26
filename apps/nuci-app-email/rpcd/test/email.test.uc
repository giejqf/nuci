// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,readfile,lstat,lsdir,chmod,unlink,rmdir} from 'fs';
import {test,eq,ok,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {fields,field_ok,extra,arguments_} from 'nuci.app.email-spec';
import {STORE,files,metadata,upload,prune_files} from 'nuci.app.email-files';
import {section_valid,config_valid,prepare,queue,status,service} from 'nuci.app.email';
let root=mkdtemp('/tmp/nuci-email-test-XXXXXX');for(let d in ['tmp','etc','etc/rc.d'])mkdir(root+'/'+d,448);writefile(root+'/etc/group','daemon:x:1:\n');
let data={emailrelay:{server:{'.type':'emailrelay',enabled:'0',mode:'server'},proxy:{'.type':'emailrelay',enabled:'1',mode:'server',port:'50125',smtp_server_interface:['127.0.0.1'],spool_dir:'/tmp/mail/spool',delivery_dir:'/tmp/mail/delivery'},cmdline:{'.type':'emailrelay',enabled:'0',mode:'cmdline',extra_cmdline:'--some-other --cmdline-options'}}},spawned=[],ctx={root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{'nuci-emailrelay':{instances:{proxy:{running:true,command:['secret-native-argument']}}}}}),spawn:a=>{push(spawned,a);return 0;},run:a=>'E-MailRelay V2.6\nOpenSSL library\n'};
function field(key){for(let f in fields)if(f.key==key)return f;return null;}
test('33 native fields validate endpoints, file paths, lists, modes and literal arguments',()=>{
 eq(length(fields),33);eq(config_valid(ctx),true);eq(config_valid({...ctx,uci:uci_stub({emailrelay:{}})}),true);
 for(let p in [['mode','proxy'],['smarthost','[::1]:2525'],['smarthost','mail.example.test:587'],['server_tls_verify','<default>'],['spool_dir','/mnt/mail data/spool'],['filter',['exit:0','copy:']],['smtp_server_interface',['127.0.0.1','::1']]])eq(field_ok(field(p[0]),p[1]),true);
 for(let p in [['mode','bad'],['port','0'],['port','65536'],['smarthost','user:password@host:25'],['smarthost','mail.test:bad'],['spool_dir','/etc'],['spool_dir','/tmp/../etc'],['server_auth','/tmp/x\n'],['smtp_server_interface',['999.1.1.1']],['filter',['exec:rm']]])eq(field_ok(field(p[0]),p[1]),false);
});
test('extra arguments accept literal argv and safe mode aliases, never shell/process-user/config-file passthrough',()=>{
 eq(extra('--no-daemon --verbose --poll 30'),[['verbose',true],['poll','30']]);
 eq(extra(['--as-proxy=127.0.0.1:25','--spool-dir','/mnt/mail data/spool']),[['forward-on-disconnect',true],['forward-to','127.0.0.1:25'],['spool-dir','/mnt/mail data/spool']]);
 for(let value in ['--user root','/etc/unsafe.conf','--log-file /etc/shadow','--some-other','--client-auth plain:dXNlcjpwYXNz','--port 65536','--poll 999999'])eq(extra(value),null);
 let a=arguments_({'.name':'proxy',mode:'proxy',smarthost:'127.0.0.1:25',client_tls:'1'});eq(slice(a,0,3),['--no-daemon','--log','--no-syslog']);ok(index(a,'--client-tls-verify')>=0);eq(a[index(a,'--client-tls-verify')+1],'<default>');eq(index(a,'--as-proxy'),-1);
});
test('a second line never passes a check: field values, extra arguments, section names, roles and actions',()=>{
 for(let p in [['port','2525\n--user root'],['smarthost','mail.test:25\n--user root'],['spool_dir','/tmp/mail\n/etc'],['spool_dir','/etc\n/tmp/mail'],['domain','lab.test\nx'],['smtp_server_interface',['127.0.0.1\n--user']],['filter',['exit:0\nexit:1']]])eq(field_ok(field(p[0]),p[1]),false,p[0]);
 eq(extra(['--poll','30\n--user','root']),null);
 for(let name in ['proxy\n','proxy\n../x','../x\nproxy'])eq(upload(ctx,name,'server_auth',b64enc('data')),2);
 eq(upload(ctx,'proxy','server_auth\nx',b64enc('data')),2);eq(service(ctx,'start\nreboot'),2);eq(length(spawned),0);
});
let auth=null,key=null,cert=null;
test('uploads create distinct private files and return metadata without secrets',()=>{
 auth=upload(ctx,'proxy','server_auth',b64enc('server plain testuser synthetic-password\n'));ok(auth.path);let second=upload(ctx,'proxy','server_auth',b64enc('server plain testuser replacement\n'));ok(auth.path!=second.path);eq(readfile(root+auth.path),'server plain testuser synthetic-password\n');eq(metadata(ctx,auth.path,true).private,true);eq(index(sprintf('%J',auth),'synthetic-password'),-1);
 eq(upload(ctx,'../shadow','server_auth',b64enc('data')),2);eq(upload(ctx,'proxy','unknown',b64enc('data')),2);eq(upload(ctx,'proxy','server_auth',b64enc('a\u0000b')),2);eq(upload(ctx,'proxy','server_tls_key',b64enc('not a key')),2);
 key=upload(ctx,'proxy','server_tls_key',b64enc('-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----\n'));cert=upload(ctx,'proxy','server_tls_certificate',b64enc('-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----\n'));ok(key.path);ok(cert.path);let ca=upload(ctx,'proxy','client_tls_verify',b64enc('-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----\n'));ok(ca.path);eq(lstat(root+ca.path).perm.group_read,true);eq(lstat(root+ca.path).perm.other_read,false);eq(lstat(root+auth.path).perm.group_read,false);
});
test('enabled TLS settings require valid file metadata and keep private keys owner-only',()=>{
 let s={...data.emailrelay.proxy,'.name':'proxy',server_auth:auth.path,server_tls:'1',server_tls_key:key.path,server_tls_certificate:cert.path};eq(section_valid(ctx,s),true);chmod(root+cert.path,420);eq(section_valid(ctx,s),true);chmod(root+key.path,420);eq(section_valid(ctx,s),false);chmod(root+key.path,384);eq(section_valid(ctx,{...s,server_tls_key:null}),false);chmod(root+cert.path,384);eq(section_valid(ctx,{...s,server_tls_key:null}),true);
 eq(section_valid(ctx,{...s,server_tls:'0',server_tls_required:'1'}),false);eq(section_valid(ctx,{...s,client_auth:'/missing'}),false);
});
test('explicit pruning preserves referenced and recent uploads and removes only old unused versions',()=>{
 let keep=upload(ctx,'proxy','client_auth',b64enc('client plain user keep\n')),old=upload(ctx,'proxy','client_auth',b64enc('client plain user old\n')),fresh=upload(ctx,'proxy','client_auth',b64enc('client plain user fresh\n'));
 for(let record in [keep,old]){let parent=substr(record.path,0,-5);writefile(root+parent+'/meta.json',sprintf('%J',{created:time()-181,role:'client_auth',section:'proxy'}));}
 data.emailrelay.proxy.client_auth=keep.path;eq(prune_files(ctx),{removed:1});ok(lstat(root+keep.path));eq(lstat(root+old.path),null);ok(lstat(root+fresh.path));delete data.emailrelay.proxy.client_auth;
});
test('preparation skips disabled-first sections and writes per-instance literal foreground argv',()=>{
 eq(prepare(ctx),true);eq(lstat(root+'/tmp/mail').perm.group_exec,true);eq(lstat(root+'/tmp/mail/spool').perm.group_read,true);let argv=readfile(root+'/tmp/nuci-email-runtime/proxy.args');ok(index(argv,'--no-daemon\n')>=0);ok(index(argv,'smtp=127.0.0.1')>=0);eq(lstat(root+'/tmp/nuci-email-runtime/server.args'),null);eq(index(argv,'--as-server'),-1);
 data.emailrelay.client={'.type':'emailrelay',enabled:'1',mode:'client',smarthost:'127.0.0.1:2525',spool_dir:'/tmp/mail/client',delivery_dir:'/tmp/mail/client/in'};eq(prepare(ctx),true);ok(index(readfile(root+'/tmp/nuci-email-runtime/client.args'),'--dont-serve\n')>=0);delete data.emailrelay.client;
});
test('status exposes bounded queue counts and file metadata, never message data, auth text or process arguments',()=>{
 let dir=root+'/tmp/mail/spool';writefile(dir+'/one.envelope','private sender metadata');writefile(dir+'/one.content','private message body');writefile(dir+'/two.envelope.bad','private failed metadata');writefile(dir+'/three.envelope.busy','private processing metadata');let q=queue(ctx,'/tmp/mail/spool');eq(q.queued,1);eq(q.failed,1);eq(q.busy,1);eq(q.bytes,length('private message body'));
 let s=status(ctx);eq(s.running,true);eq(s.running_instances,1);eq(s.version,'2.6');eq(s.tls,true);eq(s.instances[1].running,true);for(let secret in ['private sender','private message body','secret-native-argument','synthetic-password'])eq(index(sprintf('%J',s),secret),-1);
});
test('fixed service actions validate starts and never run caller-selected commands',()=>{
 for(let a in ['start','stop','restart','enable','disable'])service(ctx,a);eq(spawned[0],[RUNNER,'email','/etc/init.d/nuci-emailrelay','start']);eq(service(ctx,'restart;reboot'),2);data.emailrelay.proxy.port='bad';eq(service(ctx,'restart'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'email','/etc/init.d/nuci-emailrelay','stop']);
});
function clean(path){let s=lstat(path);if(s?.type=='directory'){for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(s)unlink(path);}
clean(root);done();
