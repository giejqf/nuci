// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,readfile,lstat,lsdir,unlink,rmdir,symlink} from 'fs';
import {test,eq,ok,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {DIR,CONF,PID,uint,ipv4,valid,config_valid,render,prepare,identity,alive,collision_free,configure_vlans,status,service,report} from 'nuci.app.eoip';
let root=mkdtemp('/tmp/nuci-eoip-test-XXXXXX');
function dir(path){let current=root;for(let part in split(path,'/')){if(!part)continue;current+='/'+part;if(!lstat(current))mkdir(current,448);}}
for(let path in ['/tmp','/etc/rc.d','/var/run','/sys/class/net','/proc/123','/dev/net'])dir(path);
let data={eoip:{old:{'.type':'eoip',enabled:'0',name:'bad'},main:{'.type':'eoip',enabled:'1',name:'7',idtun:'200',dst:'127.0.0.1',dynamic:'0',vlan:['10','4094']}}},spawned=[],ctx={root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{'nuci-eoip':{instances:{main:{running:true}}}}}),spawn:a=>{push(spawned,a);return 0;},run:a=>'native eoip log\n'};
test('native fields use canonical integers, IPv4, wire IDs and valid VLAN/device lengths',()=>{
 eq(uint('65536',1,65535),false);eq(uint('01',0,65535),false);eq(ipv4('127.0.0.1'),true);eq(ipv4('::1'),false);eq(ipv4('1.2.3.999'),false);eq(ipv4('01.2.3.4'),false);
 eq(config_valid(ctx),true);let base={...data.eoip.main,'.name':'main'};
 for(let changed in [{name:'0007'},{idtun:'65536'},{dst:'::1'},{vlan:['0']},{vlan:['4095']},{vlan:['10','10']},{vlan:['../etc']},{name:'123456',vlan:['4094']},{dst:'127.0.0.1\n[bad]'}])eq(valid({...base,...changed}),false);
 eq(valid({...base,name:'9999999999',vlan:[]}),true);eq(valid({...base,enabled:'0',dst:'legacy-invalid'}),true);
});
test('duplicate enabled names/IDs and global bounds reject without deleting or rewriting UCI',()=>{
 let before=sprintf('%J',data);data.eoip.other={...data.eoip.main,name:'8'};eq(config_valid(ctx),false);data.eoip.other.idtun='201';eq(config_valid(ctx),true);data.eoip.other.name='7';eq(config_valid(ctx),false);delete data.eoip.other;eq(sprintf('%J',data),before);
 let huge={};for(let i=0;i<17;i++)huge['n'+i]={'.type':'eoip',enabled:'0'};eq(config_valid({...ctx,uci:uci_stub({eoip:huge})}),false);eq(config_valid({...ctx,uci:uci_stub({eoip:{}})}),true);
});
test('private INI generation preserves configuration and supports zero enabled tunnels',()=>{
 let before=sprintf('%J',data);eq(render(ctx),'[zeoip7]\nid=200\ndst=127.0.0.1\ndynamic=0\n');eq(prepare(ctx),true);eq(readfile(root+CONF),render(ctx));eq(lstat(root+CONF).perm.group_read,false);eq(sprintf('%J',data),before);
 let empty={...ctx,uci:uci_stub({eoip:{}})};eq(prepare(empty),true);eq(readfile(root+CONF),'');
});
test('a valid line does not carry INI text past the checks',()=>{
 for(let over in [{dst:'127.0.0.1\nid=1'},{dst:'x\n127.0.0.1'},{idtun:'200\n[evil]'},{name:'7\n8'},{vlan:['10\n11']},{'.name':'a\nb'}])eq(valid({'.name':'main',enabled:'1',name:'7',idtun:'200',dst:'127.0.0.1',...over}),false);eq(valid({'.name':'main',enabled:'1',name:'7',idtun:'200',dst:'127.0.0.1'}),true);for(let a in ['start\n','start\nreboot'])eq(service(ctx,a),2);
});
function process_(config){config??=CONF;writefile(root+PID,'123\n');writefile(root+'/proc/123/cmdline','/usr/bin/eoip\u0000'+config+'\u0000');writefile(root+'/proc/123/stat','123 (eoip) S '+join(' ',map([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18],x=>'0'))+' 98765 0\n');if(!lstat(root+'/proc/123/exe'))symlink('/usr/bin/eoip',root+'/proc/123/exe');}
test('daemon ownership requires exact executable/config argv and kernel start time',()=>{
 process_();eq(identity(ctx,false),{pid:'123',stamp:'98765'});eq(alive(ctx,'123','98765'),true);eq(alive(ctx,'123','old'),false);process_('/etc/another.cfg');eq(identity(ctx,false),null);process_();writefile(root+'/proc/123/cmdline','/bin/sh\u0000'+CONF+'\u0000');eq(identity(ctx,false),null);process_();
});
test('VLAN setup uses fixed argv and refuses existing device collisions',()=>{
 eq(collision_free(ctx),true);dir('/sys/class/net/zeoip7/statistics');eq(collision_free(ctx),false);eq(configure_vlans(ctx),true);eq(spawned[0],['/sbin/ip','link','add','link','zeoip7','name','zeoip7.10','type','vlan','id','10']);eq(spawned[1],['/sbin/ip','link','set','dev','zeoip7.10','up']);dir('/sys/class/net/zeoip7.10');eq(configure_vlans(ctx),false);
});
test('status returns bounded sanitized device counters and actual owned-daemon state',()=>{
 writefile(root+'/sys/class/net/zeoip7/operstate','unknown\n');writefile(root+'/sys/class/net/zeoip7/statistics/rx_packets','42\n');writefile(root+'/sys/class/net/zeoip7/statistics/tx_packets','bad');let s=status(ctx);eq(s.running,true);eq(s.controller_running,true);eq(s.tunnels[1].device.rx,42);eq(s.tunnels[1].device.tx,null);eq(index(sprintf('%J',s),CONF),-1);
 data.eoip.old.name='9';data.eoip.old.vlan=['../../etc','10'];eq(length(status(ctx).tunnels[0].vlans),1);delete data.eoip.old.vlan;
});
test('service actions and bounded diagnostics cannot run caller-selected commands',()=>{
 service(ctx,'start');eq(spawned[length(spawned)-1],[RUNNER,'eoip','/etc/init.d/nuci-eoip','start']);eq(service(ctx,'restart;reboot'),2);data.eoip.main.idtun='65536';eq(service(ctx,'restart'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'eoip','/etc/init.d/nuci-eoip','stop']);eq(report(ctx),{text:'native eoip log\n',truncated:false});
});
function clean(path){let st=lstat(path);if(st?.type=='directory'){for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(st)unlink(path);}
clean(root);done();
