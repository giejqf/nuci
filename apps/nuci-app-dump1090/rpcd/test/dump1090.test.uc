// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,lstat,lsdir,unlink,rmdir,chmod,symlink} from 'fs';
import {test,eq,ok,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {fields,legacy} from 'nuci.app.dump1090-fields';
import {field_ok,config_valid,aircraft,read_instance,status,service,report} from 'nuci.app.dump1090';
let root=mkdtemp('/tmp/nuci-d1090-test-XXXXXX');for(let d in ['tmp','etc','etc/rc.d','tmp/receiver'])mkdir(root+'/'+d,448);
let data={dump1090:{main:{'.type':'dump1090','.anonymous':false,'.index':0,disabled:'0',net:'1',net_only:'1',write_json:'/tmp/receiver',lat:'52',lon:'4'}}},spawned=[],ctx={root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{'nuci-dump1090':{instances:{main:{running:true,command:['private-path']}}}}}),spawn:a=>{push(spawned,a);return 0;},run:a=>'native receiver log\n'};
function field(key){for(let f in fields)if(f.key==key)return f;return null;}
test('41 active native fields validate scalars, ports, bounds and sample formats',()=>{
 eq(length(fields),41);eq(length(legacy),12);eq(config_valid(ctx),true);eq(config_valid({...ctx,uci:uci_stub({dump1090:{}})}),true);
 for(let p in [['device_index','00000001'],['device_index',sprintf('%0128d',1)],['ifile','/mnt/ADS-B capture.iq'],['net_ri_port','30001,30011'],['net_bi_port','0'],['net_bind_address','::1'],['gain','-10'],['lat','-90'],['lon','180'],['json_location_accuracy','2'],['net_buffer','7']])eq(field_ok(field(p[0]),p[1]),true);
 for(let p in [['device_index','0\n--help'],['net_bind_address','127.0.0.1\n--net'],['write_json','/tmp/a\n'],['device_index','--help'],['ifile','/etc/../shadow'],['write_json','/etc'],['write_json','/tmp/../etc'],['net_ri_port','0,30001'],['net_ri_port','65536'],['net_ri_port','30001,30001'],['net_bind_address','999.1.1.1'],['net_bind_address',':::'],['gain','101'],['lat','90.1'],['lon','-180.1'],['json_location_accuracy','3'],['write_json_every','0.09'],['net_buffer','8'],['net_ro_size','1245'],['ifile','/tmp/a\n'],['device_index','x\u0000y'],['device_index',sprintf('%0129d',1)]])eq(field_ok(field(p[0]),p[1]),false);
});
test('enabled instances reject conflicting corrections, overlapping or unsafe report directories',()=>{
 data.dump1090.main.fix='1';data.dump1090.main.no_fix='1';eq(config_valid(ctx),false);data.dump1090.main.no_fix='0';
 data.dump1090.other={'.type':'dump1090',disabled:'0',write_json:'/tmp/receiver/other'};eq(config_valid(ctx),false);data.dump1090.other.disabled='1';eq(config_valid(ctx),true);mkdir(root+'/tmp/receiver/nested',448);symlink(root+'/tmp/receiver',root+'/tmp/alias');data.dump1090.other.disabled='0';data.dump1090.other.write_json='/tmp/alias/nested';eq(config_valid(ctx),false);delete data.dump1090.other;
 chmod(root+'/tmp/receiver',511);eq(config_valid(ctx),false);chmod(root+'/tmp/receiver',448);
 symlink(root+'/tmp/receiver',root+'/tmp/link');data.dump1090.main.write_json='/tmp/link';eq(config_valid(ctx),false);data.dump1090.main.write_json='/tmp/receiver';
 data.dump1090.main.html_dir='/obsolete/http';data.dump1090.main.debug='legacy ignored';eq(config_valid(ctx),true);
});
test('aircraft reports validate numeric positions and identifiers and remove unknown properties',()=>{
 let p=aircraft({aircraft:[{hex:'40621d',flight:' TEST123 ',alt_baro:38000,lat:52.257,lon:3.919,gs:250,track:123,rssi:-22,private:'hidden'},{hex:'~aabbcc',alt_baro:'ground',lat:91,lon:-181},{hex:'bad'}]});eq(length(p.rows),2);eq(p.rows[0].flight,'TEST123');eq(p.rows[1].ground,true);eq(p.rows[1].lat,null);eq(index(sprintf('%J',p),'private'),-1);
 let rows=[];for(let i=0;i<501;i++)push(rows,{hex:sprintf('%06x',i+1)});eq(aircraft({aircraft:rows}).truncated,true);eq(length(aircraft({aircraft:rows}).rows),500);
});
test('native files produce fresh reports and selected statistics while symlink/oversize inputs are refused',()=>{
 writefile(root+'/tmp/receiver/aircraft.json',sprintf('%J',{now:time(),messages:20,aircraft:[{hex:'40621d',alt_baro:38000}]}));writefile(root+'/tmp/receiver/receiver.json',sprintf('%J',{version:'10.2',refresh:1000,lat:52,lon:4,private:'hidden'}));writefile(root+'/tmp/receiver/stats.json',sprintf('%J',{total:{start:1,end:2,messages:20,tracks:{all:1,single_message:0},remote:{accepted:[20],bad:0},cpr:{global_ok:2,local_ok:3},private:'hidden'}}));
 let r=read_instance(ctx,data.dump1090.main);eq(r.available,true);eq(r.stale,false);eq(r.receiver.version,'10.2');eq(r.stats.cpr_global_ok,2);eq(index(sprintf('%J',r),'private'),-1);
 unlink(root+'/tmp/receiver/aircraft.json');symlink(root+'/tmp/receiver/receiver.json',root+'/tmp/receiver/aircraft.json');eq(read_instance(ctx,data.dump1090.main).available,false);unlink(root+'/tmp/receiver/aircraft.json');
 let large=sprintf('%0262145d',0);writefile(root+'/tmp/receiver/aircraft.json',large);eq(read_instance(ctx,data.dump1090.main).available,false);
});
test('public status is bounded across receivers and excludes process arguments and job logs',()=>{
 let rows=[];for(let i=0;i<300;i++)push(rows,{hex:sprintf('%06x',i+1)});writefile(root+'/tmp/receiver/aircraft.json',sprintf('%J',{now:1,aircraft:rows}));mkdir(root+'/tmp/other',448);writefile(root+'/tmp/other/aircraft.json',sprintf('%J',{now:1,aircraft:rows}));data.dump1090.other={'.type':'dump1090',disabled:'0',write_json:'/tmp/other'};
 let s=status(ctx);eq(s.running,true);eq(s.boot,false);eq(length(s.instances[0].aircraft)+length(s.instances[1].aircraft),500);eq(s.instances[1].truncated,true);eq(s.instances[0].stale,true);eq(index(sprintf('%J',s),'private-path'),-1);delete data.dump1090.other;
});
test('service controls use only the NuCI adapter and validate starts; reports use fixed bounded logread argv',()=>{
 for(let a in ['start','stop','restart','enable','disable'])service(ctx,a);eq(spawned[0],[RUNNER,'dump1090','/etc/init.d/nuci-dump1090','start']);eq(service(ctx,'restart;reboot'),2);eq(service(ctx,'restart\n'),2);data.dump1090.main.net_ri_port='invalid';eq(service(ctx,'restart'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'dump1090','/etc/init.d/nuci-dump1090','stop']);
 let r=report({...ctx,run:a=>{eq(a,['/sbin/logread','-e','dump1090','-l','80']);return 'native receiver log\n';}});eq(r.text,'native receiver log\n');
});
function clean(path){let s=lstat(path);if(s?.type=='directory'){for(let n in lsdir(path)??[])clean(path+'/'+n);rmdir(path);}else if(s)unlink(path);}
clean(root);done();
