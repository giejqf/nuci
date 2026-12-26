// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,open,lstat,lsdir,unlink,rmdir,symlink,chmod} from 'fs';
import {test,eq,done} from 'harness';
import {ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {lan_address,status,service,report,domains,write_domains,domains_text,parse_statistics,route_rows,subnet_ok,source_ok} from 'nuci.app.antiblock';
const root=mkdtemp('/tmp/nuci-antiblock-test-XXXXXX');
for(let d in ['etc','etc/rc.d','etc/init.d','sys','sys/class','sys/class/net','sys/class/net/lo','sys/class/net/abdev0','proc','proc/net','tmp','tmp/antiblock'])mkdir(root+'/'+d,448);
const summary='Statistics 11.11.2026 02:57:03 - 11.11.2026 02:57:13\nDNS packets processed: 42\nDNS parsing errors   : 1\nIn route table:\n    Route 1          : 2\n';
writefile(root+'/tmp/antiblock/stat.txt',summary);
writefile(root+'/etc/init.d/antiblock','');
function ctx(ran,routes,extra){return {root,ubus:ubus_stub({'service.list':{'nuci-antiblock':{instances:{main:{running:true}}}}}),spawn:a=>{push(ran??[],a);return 0;},uci:{get:(c,s,k)=>c=='network'?'192.168.1.1/24':({enabled:'1',log:'1',stat:'1',blacklist:['198.19.0.0/16'],...(extra??{})})[k],foreach:(c,t,cb)=>{for(let r in routes??[{gateway:'abdev0',domains_path:'/etc/antiblock/test.txt'}])cb(r);}}};}
test('status follows procd, devices and boot state; statistics use actual backend format',()=>{
 let c=ctx();let st=status(c);eq(st.running,true);eq(st.enabled,false);eq(st.devices,['abdev0']);eq(st.statistics,{processed:42,errors:1,routes:[2]});
 writefile(root+'/etc/rc.d/S99nuci-antiblock','');eq(status(c).enabled,true);unlink(root+'/etc/rc.d/S99nuci-antiblock');
 eq(parse_statistics(''),{processed:null,errors:null,routes:[]});
});
test('without the backend the status says so and no job is started',()=>{
 let ran=[];let c=ctx(ran);eq(status(c).installed,true);
 unlink(root+'/etc/init.d/antiblock');eq(status(c).installed,false);
 for(let a in ['start','stop','enable'])eq(service(c,a),4);
 eq(ran,[]);writefile(root+'/etc/init.d/antiblock','');
});
test('LAN capture address supports plain, CIDR and multiple-address configurations',()=>{
 for(let v in ['192.168.1.1','192.168.1.1/24',['fd00::1/64','192.168.1.1/24']])eq(lan_address({uci:{get:()=>v}}),'192.168.1.1');
 for(let v in [null,'','0.0.0.0','999.1.2.3/24','fd00::1/64'])eq(lan_address({uci:{get:()=>v}}),null);
});
test('service actions are fixed argv and invalid config never starts a job',()=>{
 let ran=[];let c=ctx(ran);
 for(let a in ['start','stop','restart','enable','disable'])service(c,a);
 eq(ran,map(['start','stop','restart','enable','disable'],a=>[RUNNER,'antiblock','/etc/init.d/nuci-antiblock',a]));
 for(let a in [null,1,{},'constructor','restart; reboot','start\n'])eq(service(c,a),2);
 eq(service(ctx(ran,[]),'start'),2);
 eq(service(ctx(ran,[{gateway:'abdev0;kill',domains_path:'/etc/antiblock/test.txt'}]),'restart'),2);
 eq(service(ctx(ran,[{gateway:'abdev0\n',domains_path:'/etc/antiblock/test.txt'}]),'start'),2);
 eq(service(ctx(ran,null,{blacklist:['0.0.0.0/0']}),'start'),2);
 let many=[];for(let i=0;i<123;i++)push(many,'198.19.0.0/16');
 eq(service(ctx(ran,null,{blacklist:many}),'start'),2);
 eq(length(ran),5);
});
test('source and excluded-subnet bounds match the native argument constraints',()=>{
 for(let v in ['198.19.0.0/16','1.2.3.4/32','0.0.0.0/1'])eq(subnet_ok(v),true);
 for(let v in ['0.0.0.0/0','1.2.3.4/33','300.1.2.3/8','::/64','1.2.3.4','1.2.3.4/32\n','1.2.3.4/32\n-x'])eq(subnet_ok(v),false);
 for(let v in ['https://example.net/domains.txt','http://127.0.0.1:9999/list','/etc/antiblock/test.txt'])eq(source_ok(v),true);
 for(let v in ['/','/etc/../shadow','/etc/./file','/etc/dir/','bad','https://user:secret@example.net/list','/tmp/a\nb','/tmp/a\n','https://example.net/list\n--x'])eq(source_ok(v),false);
});
test('domain files are normalized, atomically replaced and never follow symlinks',()=>{
 let c=ctx();eq(domains(c,'example.txt'),{exists:false,text:'',count:0,truncated:false});
 eq(write_domains(c,'example.txt','EXAMPLE.NET\n\n sub.example.net \r\n'),{exists:true,text:'example.net\nsub.example.net\n',count:2,truncated:false});
 eq(write_domains(c,'example.txt',''),{exists:true,text:'',count:0,truncated:false});
 for(let n in ['../shadow','/etc/shadow','.hidden.txt','foo/bar.txt','bad.json','a.txt\n','a\nb.txt'])eq(write_domains(c,n,'example.net\n'),2);
 for(let v in ['*.example.net','https://example.net','# comment','a..b','a\u0000b'])eq(write_domains(c,'example.txt',v),2);
 symlink('/etc/passwd',root+'/etc/antiblock/link.txt');eq(domains(c,'link.txt'),6);eq(write_domains(c,'link.txt','example.net'),6);
 let l63=replace(sprintf('%63s',''),/ /gs,'a');
 eq(domains_text(l63+'.example.net'),l63+'.example.net\n');eq(domains_text(l63+'a.example.net'),null);
 for(let v in ['-a.example.net','a-.example.net'])eq(domains_text(v),null);
 chmod(root+'/etc/antiblock',511);eq(domains(c,'example.txt'),6);eq(write_domains(c,'example.txt','example.net'),6);chmod(root+'/etc/antiblock',448);
});
test('large domain files cannot be silently truncated by the editor',()=>{
 let c=ctx();writefile(root+'/etc/antiblock/large.txt',replace(sprintf('%32769s',''),' ','a'));
 let d=domains(c,'large.txt');eq(d.truncated,true);eq(d.count,null);eq(length(d.text),32768);
 eq(domains_text(replace(sprintf('%32769s',''),' ','a')),null);
});
test('reports have a fixed kind and bounded tail; links are refused',()=>{
 let c=ctx();eq(report(c,'statistics').text,summary);eq(report(c,'../shadow'),2);
 let p=root+'/tmp/antiblock/log.txt';writefile(p,replace(sprintf('%70000s',''),' ','a')+'TAIL');let r=report(c,'log');eq(r.truncated,true);eq(length(r.text),65536);eq(substr(r.text,-4),'TAIL');unlink(p);
 symlink('/etc/passwd',p);eq(report(c,'log').exists,false);unlink(p);
});
test('kernel routes decode little-endian IPv4, filter devices and masks, and collapse duplicate keys',()=>{
 writefile(root+'/proc/net/route','Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\n'+
 'abdev0 210012C6 00000000 0001 0 0 0 FFFFFFFF 0 0 0\n'+
 'abdev0 210012C6 00000000 0001 0 0 1 FFFFFFFF 0 0 0\n'+
 'abdev0 000012C6 00000000 0001 0 0 0 0000FFFF 0 0 0\n'+
 'other 220012C6 00000000 0001 0 0 0 FFFFFFFF 0 0 0\n');
 eq(route_rows(ctx(),['abdev0']),{rows:[{device:'abdev0',address:'198.18.0.33'}],truncated:false});
});
function clean(p){let s=lstat(p);if(s?.type=='directory'){for(let n in lsdir(p)??[])clean(p+'/'+n);rmdir(p);}else unlink(p);}
clean(root);done();
