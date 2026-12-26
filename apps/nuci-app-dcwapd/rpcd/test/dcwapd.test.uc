// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,mkdir,writefile,readfile,stat,lstat,lsdir,unlink,rmdir,symlink,chmod} from 'fs';
import {test,eq,done} from 'harness';
import {uci_stub,ubus_stub} from 'stubs';
import {RUNNER} from 'nuci.job';
import {field_ok,config_valid,missing_bridges,runtime_valid,prepare_runtime,cleanup_generated,unexpected_files,parse_kernel,status,service} from 'nuci.app.dcwapd';
let root=mkdtemp('/tmp/nuci-dcwapd-test-XXXXXX');
for(let dir in ['tmp','proc','sys','sys/class','sys/class/net','sys/class/net/dcwpri','sys/class/net/dcwpri/bridge','sys/class/net/dcwdat','sys/class/net/dcwdat/bridge'])mkdir(root+'/'+dir,448);
writefile(root+'/proc/macremapctl','');
let data={dcwapd:{general:{'.type':'general','.anonymous':false,'.index':0,enabled:'1',tmpdir:'/tmp/nuci-dcw-test'},channel0:{'.type':'channel-set',enabled:'1',ssid:'Primary',bridge:'dcwpri',data_channels:'data0'},data0:{'.type':'datachannel',ssid:'Data',bridge:'dcwdat',interfaces:'eth0'},filter0:{'.type':'filter',packet_size:'*',source_ip:'*',source_port:'80',protocol:'tcp',dest_port:'*'},TFP_Default:{'.type':'filter-set',mac:'*',filters:'filter0'}}};
let spawned=[],ctx={root,uci:uci_stub(data),ubus:ubus_stub({'service.list':{'nuci-dcwapd':{instances:{main:{running:true,command:['private-native-command']}}}}}),run:a=>'MAC Address Re-Mapper Running Configuration:\n  Filters: (Total Count 1)\n  Remap Entries: (Total Count 2)\n',spawn:a=>{push(spawned,a);return 0;}};
test('native configuration and typed filter fields validate independently of UCI metadata',()=>{
 eq(config_valid(ctx),true);eq(runtime_valid(ctx),true);
 for(let p in [['source_ip','[2001:db8::/64]'],['source_ip','192.0.2.1-192.0.2.20'],['source_port','80-443'],['protocol','udp6'],['interfaces','eth0 phy0-ap0']])eq(field_ok(p[0],p[1]),true);
 for(let p in [['source_ip','2001:db8::/64'],['source_ip','[2001:db8::/129]'],['source_ip','999.1.1.1'],['source_port','443-80'],['packet_size','65536'],['tmpdir','/tmp/../etc'],['interfaces','eth0;reboot'],['ssid','x\n'],['source_port','80\n443'],['protocol','tcp\nudp'],['bridge','br0\nx'],['interfaces','eth0\nphy0'],['mac','02:11:22:33:44:55\nx'],['tmpdir','/tmp/a\nb'],['filters','a\nb'],['filters',['filter0']]])eq(field_ok(p[0],p[1]),false);
});
test('native profile limits and graph references reject missing and unsafe targets',()=>{
 data.dcwapd.TFP_Default.filters='missing';eq(config_valid(ctx),false);data.dcwapd.TFP_Default.filters=join(' ',['filter0','filter0','filter0','filter0','filter0','filter0','filter0','filter0','filter0','filter0','filter0']);eq(config_valid(ctx),false);data.dcwapd.TFP_Default.filters='filter0';
 data.dcwapd.channel0.data_channels='missing';eq(config_valid(ctx),false);data.dcwapd.channel0.data_channels='data0';
 data.dcwapd.filter0.source_ip='[2001:db8::1]';data.dcwapd.filter0.protocol='tcp4';eq(config_valid(ctx),false);data.dcwapd.filter0.source_ip='*';data.dcwapd.filter0.protocol='tcp';eq(config_valid(ctx),true);
});
test('runtime checks require real bridge directories and kernel availability',()=>{
 rmdir(root+'/sys/class/net/dcwdat/bridge');eq(missing_bridges(ctx),['dcwdat']);eq(runtime_valid(ctx),false);mkdir(root+'/sys/class/net/dcwdat/bridge',448);eq(runtime_valid(ctx),true);
 unlink(root+'/proc/macremapctl');eq(runtime_valid(ctx),false);writefile(root+'/proc/macremapctl','');
});
test('profile cleanup removes only tracked generated files and refuses unknown files or symlinks',()=>{
 eq(prepare_runtime(ctx),0);let dir=root+'/tmp/nuci-dcw-test';writefile(dir+'/TFP_Default.tfp','original');chmod(dir+'/TFP_Default.tfp',438);eq(prepare_runtime(ctx),2);chmod(dir+'/TFP_Default.tfp',384);
 data.dcwapd.Extra={'.type':'filter-set',mac:'02:11:22:33:44:55',filters:'filter0'};eq(prepare_runtime(ctx),0);writefile(dir+'/Extra.tfp','old');delete data.dcwapd.Extra;
 eq(unexpected_files(ctx),[]);eq(prepare_runtime(ctx),0);eq(lstat(dir+'/Extra.tfp'),null);eq(readfile(dir+'/TFP_Default.tfp'),'original');
 writefile(dir+'/Foreign.tfp','leave');eq(unexpected_files(ctx),['Foreign.tfp']);eq(prepare_runtime(ctx),2);eq(readfile(dir+'/Foreign.tfp'),'leave');unlink(dir+'/Foreign.tfp');
 symlink(dir,root+'/tmp/nuci-dcw-link');data.dcwapd.general.tmpdir='/tmp/nuci-dcw-link';eq(prepare_runtime(ctx),2);data.dcwapd.general.tmpdir='/tmp/nuci-dcw-test';unlink(root+'/tmp/nuci-dcw-link');
 cleanup_generated(ctx);eq(lstat(dir+'/TFP_Default.tfp'),null);eq(lstat(root+'/tmp/nuci-dcwapd-generated.json'),null);
});
test('kernel status is bounded and excludes service commands and job output',()=>{
 let s=status(ctx);eq(s.running,true);eq(s.kernel.filters,1);eq(s.kernel.remaps,2);eq(index(sprintf('%J',s),'private-native-command'),-1);eq(s.job.log,null);
 let raw='';for(let i=0;i<66000;i++)raw+='x';let parsed=parse_kernel(raw);eq(length(parsed.output),65536);eq(parsed.truncated,true);
});
test('service controls use only the NuCI controller and fixed argv',()=>{
 for(let a in ['start','stop','restart','enable','disable'])service(ctx,a);eq(spawned[0],[RUNNER,'dcwapd','/etc/init.d/nuci-dcwapd','start']);eq(service(ctx,'restart;reboot'),2);data.dcwapd.general.enabled='0';eq(service(ctx,'start'),2);service(ctx,'stop');eq(spawned[length(spawned)-1],[RUNNER,'dcwapd','/etc/init.d/nuci-dcwapd','stop']);
});
function remove_tree(path){let st=lstat(path);if(!st)return;if(st.type=='directory'){for(let name in lsdir(path)??[])remove_tree(path+'/'+name);rmdir(path);}else unlink(path);}
remove_tree(root);done();
