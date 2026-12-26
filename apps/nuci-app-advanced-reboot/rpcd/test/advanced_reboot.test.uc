// SPDX-License-Identifier: Apache-2.0
'use strict';
import { readfile, writefile, mkdir, mkdtemp, symlink, unlink } from 'fs';
import { test, eq, ok, here, done } from 'harness';
import { valid_profile, probe, status, select, poweroff, execute_select, execute_poweroff, inspect, execute_inspect, release_info, reboot, execute_reboot } from 'nuci.app.advanced_reboot';
import { RUNNER } from 'nuci.job';
const app = here() + '/../../apps/nuci-app-advanced-reboot';
const catalog = readfile(app + '/root/usr/share/nuci/advanced-reboot/boards.json');
const profiles = json(catalog).profiles;

function fixture(p) {
	let root = mkdtemp('/tmp/nuci-advanced-reboot-XXXXXX');
	for (let d in ['/tmp','/tmp/sysinfo','/tmp/nuci-jobs','/tmp/nuci-jobs/advanced-reboot','/proc','/dev','/etc','/sbin','/usr','/usr/sbin','/usr/share','/usr/share/nuci','/usr/share/nuci/advanced-reboot','/sys','/sys/class','/sys/class/ubi','/sys/class/ubi/ubi0']) mkdir(root + d);
	writefile(root + '/usr/share/nuci/advanced-reboot/boards.json', catalog);
	writefile(root + '/tmp/sysinfo/board_name', p?.boards[0] ?? 'qemu-kvm-virtual-machine');
	writefile(root + '/etc/openwrt_release', "DISTRIB_DESCRIPTION='OpenWrt test release'\n");
	writefile(root + '/sbin/poweroff', '');
	writefile(root + '/sbin/reboot', '');
	writefile(root + '/usr/sbin/unsquashfs', '');
	let env = {};
	let mtd = {};
	if (p) {
		for (let i = 0; i < length(p.variables); i++) if (p.slots[0].values[i] != null) env[p.variables[i]] = p.slots[0].values[i];
		for (let slot in p.slots) for (let name in [slot.kernel, slot.root]) if (name) {
			if (match(name, /^mtd/s)) mtd[name] = (name == slot.kernel ? 'kernel' : 'rootfs') + slot.id;
			let header = join('', map([0,1,2,3], i => sprintf('%c', [0x27,0x05,0x19,0x56][i]))) + join('', map([0,1,2,3,4,5,6], i=>'....')) + 'OpenWrt kernel image';
			writefile(root + '/dev/' + name, header);
		}
		if (p.selector == 'persist-byte' || p.selector == 'dual-flag') {
			mtd.mtd99 = p.selector == 'persist-byte' ? 'persist' : '0:dual_flag';
			writefile(root + '/dev/mtd99', (p.selector == 'persist-byte' ? 'ABCD' : '') + sprintf('%c', p.slots[0].flag) + 'tail');
			symlink('mtd99', root + '/dev/mtdblock99');
		}
		if (p.slots[0].root && match(p.slots[0].root, /^mtd/s)) writefile(root + '/sys/class/ubi/ubi0/mtd_num', substr(p.slots[0].root, 3));
	}
	if (p?.selector == 'bootconfig') {
		let bytes = sprintf('%c%c%c%c',160,161,162,163) + '....' + sprintf('%c%c%c%c',2,0,0,0);
		for (let name in ['0:HLOS','rootfs']) bytes += name + join('',map([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],i=>i<16-length(name)?sprintf('%c',0):'')) + sprintf('%c%c%c%c',0,0,0,0);
		while(length(bytes)<332)bytes+=sprintf('%c',0);
		bytes+=sprintf('%c%c%c%c',176,177,178,179);
		writefile(root+'/dev/mtd97',bytes);writefile(root+'/dev/mtd98',bytes);mtd.mtd97='0:bootconfig';mtd.mtd98='0:bootconfig1';
	}
	writefile(root + '/proc/mtd', join('\n', map(keys(mtd), dev => `${dev}: 02000000 00020000 "${mtd[dev]}"`)));
	writefile(root + '/proc/cmdline', 'root=ubi0:rootfs');
	let commands=[]; let spawned=[]; let state={ fail_write:false, fail_sync:false, config:0 };
	return {
		root, commands, spawned, env, state,
		spawn: argv => {push(spawned, argv);return 0;},
		exec: argv => {
			push(commands, argv);
			if (index(['/usr/sbin/fw_printenv','/usr/sbin/fw_printsys'], argv[0]) >= 0) {
				let key=argv[2];
				return key in env ? {rc:0,out:env[key]+'\n'} : {rc:1,out:`## Error: "${key}" not defined\n`};
			}
			if (index(['/usr/sbin/fw_setenv','/usr/sbin/fw_setsys'], argv[0]) >= 0) {
				if (state.fail_write) return {rc:1,out:'failure'};
				for (let line in split(readfile(argv[2]) ?? '', '\n')) if (length(line)) {
					let space=index(line,' ');
					if (space < 0) delete env[line]; else env[substr(line,0,space)]=substr(line,space+1);
				}
				return {rc:0,out:''};
			}
			if (argv[0] == '/sbin/mtd') {writefile(argv[3],readfile(argv[2]));return {rc:0,out:''};}
			if (argv[0]=='/usr/sbin/unsquashfs') return {rc:0,out:"DISTRIB_DESCRIPTION='OpenWrt alternate test'\nDISTRIB_RELEASE='25.12.test'\nUNSAFE='not returned'\n"};
			if (argv[0]=='/bin/sync') return {rc:state.fail_sync?1:0,out:''};
			if (index(['/sbin/reboot','/sbin/poweroff'],argv[0])>=0) return {rc:0,out:''};
			return {rc:1,out:'unexpected command'};
		},
	};
}

test('registry covers every enabled upstream hardware profile without executable command fields',()=>{
	eq(length(profiles),44);
	let seen={};
	for(let p in profiles){ok(valid_profile(p),p.name);for(let board in p.boards){ok(!seen[board],board);seen[board]=true;}ok(!('commands' in p));}
});
test('unknown hardware never accesses the environment or launches a boot-switch job',()=>{
	let c=fixture(null);
	eq(probe(c).supported,false);eq(status(c).poweroff,true);
	eq(select(c,2,1,true,false),8);eq(execute_select(c,2,1,false),8);
	eq(c.commands,[]);eq(c.spawned,[]);
});
test('every registered protocol identifies the selected bank and can switch using only fixed tools',()=>{
	for(let p in profiles){
		let c=fixture(p);
		let st=probe(c);ok(st.supported,p.name+':'+st.reason);eq(st.selected,1,p.name);
		eq(select(c,2,1,true,true).name,'advanced-reboot',p.name);
		eq(c.spawned,[[RUNNER,'advanced-reboot','/usr/libexec/nuci/advanced-reboot','select','2','1','1']]);
		eq(execute_select(c,2,1,true),0,p.name);
		eq(c.commands[length(c.commands)-1],['/sbin/reboot'],p.name);
		eq(probe(c).selected,2,p.name+' readback');
		eq(execute_select(c,1,2,true),0,p.name+' reverse');
		eq(probe(c).selected,1,p.name+' reverse readback');
	}
});
test('confirmation, stale bank and one-way vendor acknowledgement are enforced',()=>{
	let c=fixture(profiles[1]);
	for(let bank in [null,'2',0,3,{},'2;reboot'])eq(select(c,bank,1,true,false),2);
	eq(select(c,2,1,false,false),2);eq(select(c,2,2,true,false),2);eq(select(c,1,1,true,false),2);
	eq(c.spawned,[]);
	let w=filter(profiles,p=>p.selector=='persist-byte')[0];c=fixture(w);
	eq(select(c,2,1,true,false),6);eq(c.spawned,[]);
});
test('failed writes, selector read failures and failed sync never reboot',()=>{
	let p=filter(profiles,p=>p.selector=='uboot-env' && p.variables[0]=='boot_part')[0];
	let c=fixture(p);c.state.fail_write=true;
	eq(execute_select(c,2,1,true),9);ok(!length(filter(c.commands,a=>a[0]=='/sbin/reboot')));
	c=fixture(p);c.state.fail_sync=true;
	eq(execute_select(c,2,1,true),9);ok(!length(filter(c.commands,a=>a[0]=='/sbin/reboot')));
	c=fixture(p);c.env.boot_part='unrecognized';eq(probe(c).supported,false);eq(execute_select(c,2,1,true),8);
});
test('a damaged environment, for which the tool shows its own defaults, is neither trusted nor written',()=>{
	// uboot-envtools 2025.10-r2: this warning, then a default or "not defined"; fw_setenv would store the defaults.
	let warning='Warning: Bad CRC, using default environment\n';
	for(let p in filter(profiles,p=>length(p.variables))){
		let c=fixture(p);let intact=c.exec;
		c.exec=argv=>{let r=intact(argv);return index(argv[0],'/usr/sbin/fw_print')==0?{...r,out:warning+r.out}:r;};
		eq(probe(c).supported,false,p.name);
		ok(execute_select(c,2,1,true)!=0,p.name);
		ok(!length(filter(c.commands,a=>index(a[0],'/usr/sbin/fw_set')==0||a[0]=='/sbin/reboot')),p.name);
	}
});
test('power off requires explicit confirmation; executor only syncs and powers off',()=>{
	let c=fixture(null);
	eq(poweroff(c,false),2);eq(poweroff(c,'true'),2);eq(c.spawned,[]);
	eq(poweroff(c,true).name,'advanced-reboot');
	eq(execute_poweroff(c),0);eq(c.commands,[['/bin/sync'],['/sbin/poweroff']]);
});
test('image inspection only extracts OS metadata with bounded tools and private cache',()=>{
	let p=filter(profiles,p=>p.selector=='uboot-env' && p.slots[1].root!=null)[0];
	let c=fixture(p);let root=p.slots[1].root;
	writefile(c.root+'/dev/'+root,'hsqs fixture');symlink(root,c.root+'/dev/'+replace(root,'mtd','mtdblock'));
	eq(inspect(c,2).name,'advanced-reboot-inspect');
	eq(execute_inspect(c,2),0);
	let details=status(c).details;
	eq(details[0].description,'OpenWrt alternate test');eq(details[0].version,'25.12.test');
	let commands=filter(c.commands,a=>a[0]=='/usr/sbin/unsquashfs');
	eq(commands[0],['/usr/sbin/unsquashfs','-p','1','-mem','16M','-cat',c.root+'/dev/'+replace(root,'mtd','mtdblock'),'etc/openwrt_release']);
	eq(inspect(c,'2'),2);eq(execute_inspect(fixture(null),2),8);
	eq(release_info('PRETTY_NAME="Example OS"\nVERSION_ID="1.0"\nPASSWORD=secret'),{description:'Example OS',version:'1.0'});
});
test('reboot is confirmed and inspection jobs exclude boot actions',()=>{
	let c=fixture(null);eq(reboot(c,false),2);eq(reboot(c,true).name,'advanced-reboot');
	eq(execute_reboot(c),0);eq(c.commands,[['/bin/sync'],['/sbin/reboot']]);
	mkdir(c.root+'/tmp/nuci-jobs/advanced-reboot-inspect');mkdir(c.root+'/proc/123');
	writefile(c.root+'/tmp/nuci-jobs/advanced-reboot-inspect/pid','123');writefile(c.root+'/proc/123/stat','running');
	eq(poweroff(c,true),6);eq(reboot(c,true),6);
});
done();
