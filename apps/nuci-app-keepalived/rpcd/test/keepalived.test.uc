// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,readfile,lstat,lsdir,rmdir,unlink,symlink,stat} from 'fs';
import {test,eq,ok,done,here} from 'harness';
import {schema,field_ok,issues,event,snapshot_rows,status,service,snapshot,file_get,file_set} from 'nuci.app.keepalived';
let root=mkdtemp('/tmp/nuci-keepalived-test-XXXXXX');for(let p in ['etc','etc/keepalived','etc/rc.d','usr','usr/share','usr/share/nuci','var','var/run','var/run/keepalived','var/run/keepalived/ha_INSTANCE','tmp'])mkdir(root+'/'+p,448);
writefile(root+'/usr/share/nuci/keepalived-schema.json',readfile(here()+'/../../apps/nuci-app-keepalived/root/usr/share/nuci/keepalived-schema.json'));
let rows=[{'.name':'globals','.type':'globals',enabled:'1'},{'.name':'vip','.type':'ipaddress',name:'vip',address:'198.18.0.9/24'},{'.name':'ha','.type':'vrrp_instance',name:'ha',interface:'nuci-ka',virtual_router_id:'42',virtual_ipaddress:['vip']}],calls=[],ctx={root,uci:{foreach:(_c,_t,fn)=>{for(let row in rows)fn(row);}},ubus:{call:()=>({keepalived:{instances:{instance1:{running:true,pid:123,command:['/usr/sbin/keepalived','-n','-f','/tmp/keepalived.conf']}}}})},spawn:a=>{push(calls,a);return 0;}};
test('shared schema bounds native numbers, flags and IPv4/IPv6 fields',()=>{eq(length(keys(schema(ctx))),15);ok(field_ok({kind:'cidr'},'2001:db8::1/64'));ok(!field_ok({kind:'cidr'},'2001:db8::1/129'));ok(!field_ok({kind:'token'},'bad\n}'));ok(!field_ok({kind:'flag'},'0'));ok(field_ok({kind:'flag'},''));ok(!field_ok({kind:'int',min:1,max:255},'01'));});
test('cross-section references and duplicate names are validated',()=>{eq(issues(ctx),[]);rows[2].virtual_ipaddress=['missing'];eq(issues(ctx)[0].field,'virtual_ipaddress');rows[2].virtual_ipaddress=['vip'];push(rows,{...rows[1],'.name':'duplicate'});eq(issues(ctx)[0].field,'name');pop(rows);});
test('native notification events and JSON counters project only public status',()=>{writefile(root+'/var/run/keepalived/ha_INSTANCE/STATUS','NOTIFY_MASTER\n');writefile(root+'/var/run/keepalived/ha_INSTANCE/TIME','12345\n');eq(event(ctx,'ha','INSTANCE'),{state:'MASTER',event:12345});eq(event(ctx,'../escape','INSTANCE').state,'UNKNOWN');let raw='[{"data":{"iname":"ha","ifp_ifname":"nuci-ka","state":2,"last_transition":12345,"auth_pass":"secret"},"stats":{"advert_sent":42,"advert_rcvd":3}}]';writefile(root+'/tmp/keepalived.json',raw);eq(snapshot_rows(raw)[0].sent,42);ok(index(sprintf('%J',snapshot_rows(raw)),'secret')<0);eq(snapshot_rows('bad'),[]);let s=status(ctx);eq(s.running,true);eq(s.instances[0].state,'MASTER');eq(s.instances[0].sent,42);eq(s.boot,false);});
test('alternative-file JSON instances and fractional native timestamps are reported',()=>{let raw='[{"data":{"iname":"raw","ifp_ifname":"nuci-ka","state":2,"last_transition":12345.5},"stats":{"advert_sent":9}}]';writefile(root+'/tmp/keepalived.json',raw);eq(snapshot_rows(raw)[0].transition,12345.5);rows[0].alt_config_file='/etc/keepalived/raw.conf';let st=status(ctx),found=filter(st.instances,r=>r.name=='raw')[0];eq(found.state,'MASTER');eq(found.sent,9);delete rows[0].alt_config_file;});
test('an instance whose event was lost takes the state of its group, then of the last report', () => {
	let of = () => filter(status(ctx).instances, i => i.name == 'ha')[0].state;
	unlink(root + '/var/run/keepalived/ha_INSTANCE/STATUS');
	writefile(root + '/tmp/keepalived.json', '[{"data":{"iname":"ha","state":1},"stats":{}}]');
	eq(of(), 'BACKUP');
	push(rows, { '.name': 'both', '.type': 'vrrp_sync_group', name: 'both', group: [ 'ha' ] });
	mkdir(root + '/var/run/keepalived/both_GROUP', 448);
	writefile(root + '/var/run/keepalived/both_GROUP/STATUS', 'NOTIFY_FAULT\n');
	eq(of(), 'FAULT');
	pop(rows);
	writefile(root + '/var/run/keepalived/ha_INSTANCE/STATUS', 'NOTIFY_MASTER\n');
	eq(of(), 'MASTER');
});
test('service jobs are fixed and invalid configuration cannot start',()=>{eq(service(ctx,'constructor'),2);ok(type(service(ctx,'reload'))=='object');eq(calls[0],['/usr/libexec/nuci/run-job','keepalived','/etc/init.d/keepalived','reload']);rows[2].virtual_router_id='0';eq(service(ctx,'start'),2);ok(type(service(ctx,'stop'))=='object');rows[2].virtual_router_id='42';ok(type(snapshot(ctx))=='object');eq(calls[-1],['/usr/libexec/nuci/run-job','keepalived-stats','/usr/libexec/nuci/keepalived-snapshot']);});
test('scoped files save atomically with stale revision, size, traversal and symlink guards',()=>{let a=file_get(ctx,'notification','');eq(a.revision,'absent');let b=file_set(ctx,'notification','','#!/bin/sh\necho test\n',a.revision);eq(b.text,'#!/bin/sh\necho test\n');eq(file_set(ctx,'notification','','stale',a.revision),2);eq(file_get(ctx,'key','../escape'),2);let k=file_set(ctx,'key','owned','private','absent');eq(k.text,'');eq(readfile(root+'/etc/keepalived/keys/owned'),'private');eq(stat(root+'/etc/keepalived/keys/owned').perm.user_read,true);eq(stat(root+'/etc/keepalived/keys/owned').perm.group_read,false);symlink('/etc/passwd',root+'/etc/keepalived/keys/link');eq(file_get(ctx,'key','link'),2);eq(file_set(ctx,'key','large',join('',map([1,2,3,4,5],()=>sprintf('%04096d',1))),'absent'),2);});
test('a private key never leaves the router, and a change to it is still noticed', () => {
	let seen = file_get(ctx, 'key', 'owned');
	eq([ seen.exists, seen.text ], [ true, '' ]);
	ok(index(b64dec(seen.revision), 'private') < 0);
	writefile(root + '/etc/keepalived/keys/owned', 'changed elsewhere');
	eq(file_set(ctx, 'key', 'owned', 'mine', seen.revision), 2);
	eq(type(file_set(ctx, 'key', 'owned', 'mine', file_get(ctx, 'key', 'owned').revision)), 'object');
	eq(readfile(root + '/etc/keepalived/keys/owned'), 'mine');
	eq(file_get(ctx, 'key', 'absent').exists, false);
});
test('text after a newline is not overlooked', () => {
	for (let name in [ 'owned\n', 'owned\n../x', '\nowned' ]) {
		eq(file_get(ctx, 'key', name), 2);
		eq(file_set(ctx, 'script', name, 'x', 'absent'), 2);
	}
	eq(service(ctx, 'start\nstop'), 2);
	for (let kind in [ 'token', 'device', 'path', 'cidr', 'password', 'email', 'digest', 'publickey' ])
		ok(!field_ok({ kind }, ({ path: '/etc/x\n/etc/y', cidr: '10.0.0.1\n/8' })[kind] ?? 'abcd\nabcd'));
	ok(!field_ok({ kind: 'int', min: 1, max: 255 }, '5\n6'));
});
test('names, devices, hosts and digests keep their exact length limits', () => {
	const a = n => join('', map(split(sprintf('%0' + n + 'd', 0), ''), () => 'a'));
	for (let limit in [ [ 'token', 1, 64 ], [ 'device', 1, 15 ], [ 'host', 1, 253 ], [ 'digest', 32, 32 ] ]) {
		let kind = limit[0], min = limit[1], max = limit[2];
		ok(field_ok({ kind }, a(min)), kind + ' shortest');
		ok(field_ok({ kind }, a(max)), kind + ' longest');
		ok(!field_ok({ kind }, a(max + 1)), kind + ' too long');
		ok(!field_ok({ kind }, '-' + a(min)), kind + ' starts with a dash');
		if (max > 2)
			ok(!field_ok({ kind }, a(max - 1) + '!'), kind + ' other character');
	}
	ok(!field_ok({ kind: 'digest' }, a(31)));
	ok(!field_ok({ kind: 'digest' }, a(31) + 'g'));
	ok(!field_ok({ kind: 'token' }, 'é'));
	// The time of an event has at most 12 digits.
	let dir = root + '/var/run/keepalived/ha_INSTANCE';
	for (let row in [ [ '123456789012', 123456789012 ], [ '1234567890123', null ], [ '12a', null ] ]) {
		writefile(dir + '/TIME', row[0] + '\n');
		eq(event(ctx, 'ha', 'INSTANCE').event, row[1]);
	}
});
test('alternative configuration retains unknown options and bypasses ignored UCI instances',()=>{rows[0].alt_config_file='/etc/keepalived/owned.conf';rows[2].virtual_router_id='invalid-but-ignored';eq(issues(ctx),[]);rows[0].alt_config_file='/bad\npath';eq(issues(ctx)[0].field,'alt_config_file');});
function clean(path){let s=lstat(path);if(s?.type=='directory'){for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(s)unlink(path);}clean(root);done();
