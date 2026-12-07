// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,done} from 'harness';
import {mkdtemp,writefile,readfile,stat,unlink,rmdir} from 'fs';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {path_ok,args_parse,field_ok,options,enroll_argv,enroll,status,service,service_valid,enroll_run} from 'nuci.app.csshnpd';
let data={sshnpd:{config:{'.type':'sshnpd','.anonymous':true,'.index':0,atsign:'@nucitest',manager:'@manager',device:'nucitest',otp:'ABC123',enabled:'1',home:'/tmp/nuci-sshnpd-test',args:'--root-domain=127.0.0.1:43211'}}},spawned=[],ctx={root:'/tmp/nuci-csshnpd-absent',uci:uci_stub(data),ubus:ubus_stub({'service.list':{sshnpd:{instances:{config:{running:true,command:['secret-otp']}}}}}),spawn:a=>{push(spawned,a);return 0;}};
test('identities, OTPs, paths and native arguments are validated independently',()=>{
 eq(service_valid(ctx),true);eq(path_ok('/root'),true);eq(field_ok('manager','@one,@two'),true);
 for(let p in [['atsign','../../shadow'],['device','Bad name'],['device','a;reboot'],['otp','ABC12'],['home','/root/../etc'],['user','root;reboot'],['args','$(touch /tmp/owned)'],['args','--local-sshd-port=65536'],['args','--key-file=/etc/shadow'],['args','--ssh-algorithm=bogus'],['args','--root-domain=localhost:65536']])eq(field_ok(p[0],p[1]),false);
});
test('native arguments accept only known flags, preserving literal values and effective root/key selection',()=>{
 let a='-v -s --permit-open=localhost:22,127.0.0.1:80 -k /tmp/test.atKeys --root-domain proxy:127.0.0.1:443';eq(args_parse(a),['-v','-s','--permit-open','localhost:22,127.0.0.1:80','-k','/tmp/test.atKeys','--root-domain','proxy:127.0.0.1:443']);let o=options({...data.sshnpd.config,args:a});eq(o.key,'/tmp/test.atKeys');eq(o.root,'proxy:127.0.0.1:443');eq(args_parse('--help'),null);eq(args_parse('--key-file'),null);
});
test('enrollment argv is fixed and follows native home, atSign and root directory',()=>{
 let argv=enroll_argv(data.sshnpd.config);eq(slice(argv,0,4),['/usr/bin/timeout','180','/usr/bin/at_activate','enroll']);eq(argv[11],'/tmp/nuci-sshnpd-test/.atsign/keys/@nucitest_key.atKeys');eq(slice(argv,-2),['-r','127.0.0.1:43211']);eq(enroll_argv({...data.sshnpd.config,otp:''}),null);
});
test('status exposes only enrollment readiness, key presence and process metadata',()=>{let s=status(ctx);eq(s.instances[0].running,true);eq(s.instances[0].has_keys,false);eq(s.instances[0].enroll_ready,true);eq(index(sprintf('%J',s),'ABC123'),-1);eq(index(sprintf('%J',s),'secret-otp'),-1);eq(s.enrollment.log,null);});
test('service actions and enrollment spawn helpers with no credentials in job arguments',()=>{service(ctx,'restart');eq(spawned[0],[RUNNER,'csshnpd-service','/etc/init.d/sshnpd','restart']);enroll(ctx,'config');eq(spawned[1],[RUNNER,'csshnpd-enroll','/usr/libexec/nuci/csshnpd','config']);eq(enroll(ctx,'../config'),2);eq(service(ctx,'start;reboot'),2);data.sshnpd.config.device='bad value';eq(service(ctx,'start'),2);eq(enroll(ctx,'config'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'csshnpd-service','/etc/init.d/sshnpd','stop']);});
test('enrollment helper creates private keys and refuses existing files',()=>{
 let root=mkdtemp('/tmp/nuci-csshnpd-helper-XXXXXX'),s={'.type':'sshnpd','.anonymous':true,'.index':0,atsign:'@test',device:'test',otp:'ABC123',home:root},path=root+'/.atsign/keys/@test_key.atKeys',ran=0,c={uci:uci_stub({sshnpd:{config:s}}),spawn:a=>{ran++;writefile(path,'private');return 0;}};
 eq(enroll_run(c,'config'),0);eq(ran,1);eq(readfile(path),'private');eq(stat(path).perm.group_read,false);eq(stat(path).perm.other_read,false);eq(stat(root+'/.atsign/keys').perm.other_exec,false);
 eq(enroll(c,'config'),2);eq(enroll_run(c,'config'),2);eq(ran,1);eq(readfile(path),'private');unlink(path);rmdir(root+'/.atsign/keys');rmdir(root+'/.atsign');rmdir(root);
});
done();
