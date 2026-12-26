// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,done} from 'harness';
import {mkdtemp,writefile,readfile,stat,unlink,rmdir} from 'fs';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {path_ok,args_parse,field_ok,options,enroll_argv,enroll,status,service,service_valid,enroll_run} from 'nuci.app.csshnpd';
let data={sshnpd:{config:{'.type':'sshnpd','.anonymous':true,'.index':0,atsign:'@nucitest',manager:'@manager',device:'nucitest',otp:'ABC123',enabled:'1',home:'/tmp/nuci-sshnpd-test',args:'--root-domain=127.0.0.1:43211'}}},spawned=[],ctx={root:'/tmp/nuci-csshnpd-absent',uci:uci_stub(data),ubus:ubus_stub({'service.list':{sshnpd:{instances:{config:{running:true,env:{USER:'root',HOME:'/tmp/nuci-sshnpd-test'},command:['/usr/bin/sshnpd','-a','@nucitest','-m','@manager','-d','nucitest','--root-domain=127.0.0.1:43211']}}}}}),spawn:a=>{push(spawned,a);return 0;}};
test('identities, OTPs, paths and native arguments are validated independently',()=>{
 eq(service_valid(ctx),true);eq(path_ok('/root'),true);eq(field_ok('manager','@one,@two'),true);
 for(let p in [['atsign','../../shadow'],['device','Bad name'],['device','a;reboot'],['otp','ABC12'],['home','/root/../etc'],['user','root;reboot'],['args','$(touch /tmp/owned)'],['args','--local-sshd-port=65536'],['args','--key-file=/etc/shadow'],['args','--ssh-algorithm=bogus'],['args','--root-domain=localhost:65536'],['args','--policy-cache-size=65'],['args','--client-key-check-secs=86401'],['args','--client-key-check-secs=-1'],['args','--permit-open="x"'],
  // A second line would reach the daemon's or at_activate's command line.
  ['atsign','@ok\n-k'],['manager','@ok\n@b'],['device','ok\n-s'],['otp','ABC123\nx'],['user','root\nx'],['home','/root\n/etc'],['pidfile','/var/run/a\nb'],['args','-v\n--help'],['enabled','1\n0']])eq(field_ok(p[0],p[1]),false);
});
test('names end at the lengths the daemon and OpenWrt allow',()=>{
 let of=n=>join('',map(split(sprintf('%'+n+'s',''),''),()=>'a'));
 for(let row in [['atsign','@',100],['device','',36],['otp','',64],['user','',32]]){eq(field_ok(row[0],row[1]+of(row[2])),true);eq(field_ok(row[0],row[1]+of(row[2]+1)),false);}
 eq(field_ok('otp','ABC123'),true);eq(field_ok('atsign','@'),false);
});
test('native arguments accept only known flags, preserving literal values and effective root/key selection',()=>{
 let a='-v -s --permit-open=localhost:22,127.0.0.1:80 -k /tmp/test.atKeys --root-domain proxy:127.0.0.1:443';eq(args_parse(a),['-v','-s','--permit-open','localhost:22,127.0.0.1:80','-k','/tmp/test.atKeys','--root-domain','proxy:127.0.0.1:443']);let o=options({...data.sshnpd.config,args:a});eq(o.key,'/tmp/test.atKeys');eq(o.root,'proxy:127.0.0.1:443');eq(args_parse('--help'),null);
 eq(args_parse('-u --storage-path=/tmp -S no-pty,permitopen="localhost:22" --policy-cache-size=0 --client-key-check-secs 86400 --require-enrollment-signature'),['-u','--storage-path','/tmp','-S','no-pty,permitopen="localhost:22"','--policy-cache-size','0','--client-key-check-secs','86400','--require-enrollment-signature']);eq(args_parse('--key-file'),null);
});
test('enrollment argv is fixed and follows native home, atSign and root directory',()=>{
 let argv=enroll_argv(data.sshnpd.config);eq(slice(argv,0,4),['/usr/bin/timeout','180','/usr/bin/at_activate','enroll']);eq(argv[11],'/tmp/nuci-sshnpd-test/.atsign/keys/@nucitest_key.atKeys');eq(slice(argv,-2),['-r','127.0.0.1:43211']);eq(enroll_argv({...data.sshnpd.config,otp:''}),null);
});
test('status exposes only enrollment readiness, key presence and process metadata',()=>{let s=status(ctx);eq(s.instances[0].running,true);eq(s.instances[0].has_keys,false);eq(s.instances[0].enroll_ready,true);eq(index(sprintf('%J',s),'ABC123'),-1);eq(index(sprintf('%J',s),'43211'),-1);eq(s.restart_needed,false);eq(s.enrollment.log,null);});
test('a running daemon with other settings than the committed ones needs a restart',()=>{
 let run=(section,instances)=>status({...ctx,uci:uci_stub({sshnpd:section}),ubus:ubus_stub({'service.list':{sshnpd:{instances}}})}).restart_needed;
 let s=data.sshnpd.config,i={config:{running:true,env:{USER:'root',HOME:s.home},command:['/usr/bin/sshnpd','-a','@nucitest','-m','@manager','-d','nucitest','--root-domain=127.0.0.1:43211']}};
 eq(run({config:s},i),false);eq(run({config:{...s,device:'other'}},i),true);eq(run({config:{...s,home:'/tmp'}},i),true);eq(run({config:{...s,args:''}},i),true);
 eq(run({config:{...s,enabled:'0'}},i),true);eq(run({config:s,second:{...s,'.index':1}},i),true);eq(run({config:{...s,device:'other'}},{}),false);
});
test('service actions and enrollment spawn helpers with no credentials in job arguments',()=>{service(ctx,'restart');eq(spawned[0],[RUNNER,'csshnpd-service','/etc/init.d/sshnpd','restart']);enroll(ctx,'config');eq(spawned[1],[RUNNER,'csshnpd-enroll','/usr/libexec/nuci/csshnpd','config']);eq(enroll(ctx,'../config'),2);eq(enroll(ctx,'config\nx'),2);eq(service(ctx,'start\nstop'),2);eq(service(ctx,'start;reboot'),2);data.sshnpd.config.device='bad value';eq(service(ctx,'start'),2);eq(enroll(ctx,'config'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'csshnpd-service','/etc/init.d/sshnpd','stop']);});
test('enrollment helper creates private keys and refuses existing files',()=>{
 let root=mkdtemp('/tmp/nuci-csshnpd-helper-XXXXXX'),s={'.type':'sshnpd','.anonymous':true,'.index':0,atsign:'@test',device:'test',otp:'ABC123',home:root},path=root+'/.atsign/keys/@test_key.atKeys',ran=0,c={uci:uci_stub({sshnpd:{config:s}}),spawn:a=>{ran++;writefile(path,'private');return 0;}};
 eq(enroll_run(c,'config'),0);eq(ran,1);eq(readfile(path),'private');eq(stat(path).perm.group_read,false);eq(stat(path).perm.other_read,false);eq(stat(root+'/.atsign/keys').perm.other_exec,false);
 eq(enroll(c,'config'),2);eq(enroll_run(c,'config'),2);eq(ran,1);eq(readfile(path),'private');unlink(path);rmdir(root+'/.atsign/keys');rmdir(root+'/.atsign');rmdir(root);
});
done();
