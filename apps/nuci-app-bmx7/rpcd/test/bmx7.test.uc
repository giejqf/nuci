// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,readfile,writefile,symlink,unlink,rmdir,lsdir,lstat} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {name_ok,device_ok,ip6,prefix_ok,field_ok,config_valid,normalize,status,service,report} from 'nuci.app.bmx7';
const FIX=getenv('NUCI_TEST_DIR')+'/../../apps/nuci-app-bmx7/rpcd/test/fixtures';
const root=mkdtemp('/tmp/nuci-bmx7-test-XXXXXX');
for(let d in ['run','run/bmx7','run/bmx7/json','run/bmx7/json/originators','run/bmx7/json/netjson'])mkdir(root+'/'+d,448);
const data={bmx7:{general:{'.type':'bmx7',hostname:'NuCI-main',runtimeDir:'/run/bmx7',jsonUpdateInterval:'1000'},json:{'.type':'plugin',plugin:'bmx7_json.so'},mesh:{'.type':'dev',dev:'nmxpair0',channel:'0'},advert:{'.type':'unicastHna',unicastHna:'fd42:7::/64'},routing:{'.type':'ipVersion',ipVersion:'6',tableHnas:'171',tablePrefHnas:'171'}}};
function ctx(ran){return {root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{bmx7:{instances:{bmx7:{running:true}}}}}),spawn:a=>{push(ran??[],a);return 0;},run:a=>{push(ran??[],a);return 'bmx7: test log\n';}};}
function fixture(name){return json(readfile(FIX+'/'+name+'.json'));}
test('safe literal fields reject path, device and protocol-grammar injection',()=>{
 eq(name_ok('mesh_1'),true);eq(name_ok('bad-name'),false);eq(device_ok('br-lan.2'),true);eq(device_ok('eth0; reboot'),false);eq(name_ok('mesh\nx'),false);eq(device_ok('eth0\nx'),false);eq(prefix_ok('fd42::/64\n'),false);
 for(let v in ['::1','fd42:7::1','2001:db8:1:2:3:4:5:6'])eq(ip6(v),true);
 for(let v in ['::::',':1:2:3:4:5:6:7','1::2::3','192.0.2.1'])eq(ip6(v),false);
 eq(prefix_ok('fd42:7::/64'),true);eq(prefix_ok('fd42::/129'),false);
});
test('preflight checks native types, unique devices, single routing policy and transmit intervals',()=>{
 eq(config_valid(ctx()),true);for(let rate in ['100M','71','257698037761']){data.bmx7.mesh.rateMax=rate;eq(config_valid(ctx()),false);}data.bmx7.mesh.rateMax='100000000';eq(config_valid(ctx()),true);delete data.bmx7.mesh.rateMax;data.bmx7.routing.tableHnas='255';eq(config_valid(ctx()),false);data.bmx7.routing.tableHnas='171';
 data.bmx7.copy={'.type':'dev',dev:'nmxpair0'};eq(config_valid(ctx()),false);delete data.bmx7.copy;
 data.bmx7.copy={'.type':'ipVersion',ipVersion:'6'};eq(config_valid(ctx()),false);delete data.bmx7.copy;
 data.bmx7.general.txMinInterval='1000';data.bmx7.general.txAvgInterval='200';eq(config_valid(ctx()),false);delete data.bmx7.general.txMinInterval;delete data.bmx7.general.txAvgInterval;
 data.bmx7.general.runtimeDir='/tmp/../etc';eq(config_valid(ctx()),false);data.bmx7.general.runtimeDir='/run/bmx7';
});
test('actual status and interface snapshots expose only whitelisted public fields',()=>{
 let raw=fixture('status');raw.status.privateKey='not returned';let p=normalize(raw,'status');eq(p.info.name,'NuCI-main');eq(p.info.nbs,1);eq(p.info.privateKey,null);
 let interfaces=normalize(fixture('interfaces'),'interfaces');eq(interfaces.rows[0].dev,'nmxpair0');eq(interfaces.rows[0].state,'UP');eq(interfaces.rows[0].rateMax,'1000M');
 let links=normalize(fixture('links'),'links');eq(links.rows[0].name,'NuCI-peer');eq(links.rows[0].rq,39);
});
test('native per-originator objects and NetJSON routes normalize independently',()=>{
 let o=normalize({originators:[fixture('originator')]},'originators').rows[0];eq(o.name,'NuCI-peer');eq(o.hops,1);eq(o.nbName,'NuCI-peer');
 let r=normalize(fixture('routes'),'routes').rows[0];eq(r.device,'nmxpair0');eq(r.hops,1);eq(r.destination_label,'NuCI-peer.8E5E71C7');
 let rows=[];for(let i=0;i<300;i++)push(rows,{dev:'mesh'});let n=normalize({interfaces:rows},'interfaces');eq(length(n.rows),256);eq(n.truncated,true);
});
test('status joins procd with bounded snapshots, hashed originator files and node routes',()=>{
 for(let name in ['status','interfaces','links'])writefile(root+'/run/bmx7/json/'+name,readfile(FIX+'/'+name+'.json'));
 writefile(root+'/run/bmx7/json/originators/8E5E71C7BCBB71686E1E4927AB0AC3A26FD1C580D7D58EAA654BD232',readfile(FIX+'/originator.json'));
 writefile(root+'/run/bmx7/json/netjson/network-routes.json',readfile(FIX+'/routes.json'));
 let st=status(ctx());eq(st.running,true);eq(st.available,true);eq(st.json_configured,true);eq(length(st.originators),1);eq(length(st.routes),1);eq(st.config_valid,true);
 data.bmx7.general.jsonUpdateInterval='0';eq(status(ctx()).available,false);data.bmx7.general.jsonUpdateInterval='1000';
 let stopped={...ctx(),ubus:ubus_stub({'service.list':{}})};eq(status(stopped).available,false);eq(status(stopped).interfaces,[]);
 unlink(root+'/run/bmx7/json/status');symlink('/etc/passwd',root+'/run/bmx7/json/status');eq(status(ctx()).available,false);unlink(root+'/run/bmx7/json/status');
});
test('names keep their length limits',()=>{
 let x=n=>{let s='';while(length(s)<n)s+='x';return s;},host=v=>field_ok({key:'hostname',kind:'hostname'},v);
 eq([name_ok(x(32)),name_ok(x(33)),name_ok('')],[true,false,false]);
 eq([device_ok(x(15)),device_ok(x(16)),device_ok('')],[true,false,false]);
 eq([host(x(32)),host(x(33))],[true,false]);
});
test('service and logs use fixed argv, rejecting invalid actions before spawning',()=>{
 let ran=[];for(let a in ['start','stop','restart','reload','enable','disable'])service(ctx(ran),a);
 eq(ran[0],[RUNNER,'bmx7','/etc/init.d/bmx7','start']);eq(ran[3],[RUNNER,'bmx7','/usr/sbin/bmx7','-f','/etc/config/bmx7','-c','configReload']);
 for(let a in ['start;reboot','start\n','constructor',null])eq(service(ctx(ran),a),2);
 data.bmx7.mesh.dev='bad device';eq(service(ctx(ran),'restart'),2);data.bmx7.mesh.dev='nmxpair0';eq(length(ran),6);
 eq(report(ctx(ran)),{text:'bmx7: test log\n',truncated:false});eq(ran[6],['/sbin/logread','-e','bmx7','-l','60']);
});
function clean(p){if(lstat(p)?.type=='directory'){for(let n in lsdir(p)??[])clean(p+'/'+n);rmdir(p);}else unlink(p);}
clean(root);done();
