// SPDX-License-Identifier: Apache-2.0
// Independent boot-selector implementation. Hardware coordinates are data;
// no executable commands are accepted from clients or device definitions.
'use strict';
import { open, stat, glob, writefile, unlink, mkdtemp, rmdir, mkdir, lstat, rename } from 'fs';
import { context, read, read_trim, shell_quote } from 'nuci.util';
import { popen } from 'fs';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';
const NAME = 'advanced-reboot';
const INFO_JOB = 'advanced-reboot-inspect';
const CACHE = '/tmp/nuci-advanced-reboot';
const HELPER = '/usr/libexec/nuci/advanced-reboot';
const PROFILES = '/usr/share/nuci/advanced-reboot/boards.json';
const VARIABLES = [ 'boot_part', 'bootcmd', 'bootimage', 'image', 'tp_boot_idx', 'bootpartition' ];
const SELECTORS = [ 'uboot-env', 'system-env', 'persist-byte', 'dual-flag', 'bootconfig' ];

function default_exec(argv) {
	let p = popen(join(' ', map(argv, shell_quote)) + ' 2>&1', 'r');
	if (!p) return { rc: 1, out: '' };
	let out = p.read(4096) ?? '';
	return { rc: p.close(), out };
}
function ctx(value) {
	let c = context(value);
	// A simulated filesystem never launches real machine-control commands by accident.
	if (c.root && !value?.spawn) c.spawn = () => 1;
	return { ...c, exec: value?.exec ?? (c.root ? () => ({rc: 1, out: ''}) : default_exec) };
}
function parse_json(value) { try { return json(value); } catch (e) { return null; } }
function node_name(value) { return type(value) == 'string' && match(value, /^(mtd[0-9]+|mmcblk[0-9]+p[0-9]+)$/s) != null; }
function valid_profile(p) {
	if (type(p) != 'object' || type(p.boards) != 'array' || type(p.name) != 'string' ||
		index(SELECTORS, p.selector) < 0 || type(p.variables) != 'array' || type(p.slots) != 'array' || length(p.slots) != 2) return false;
	let seen = {};
	for (let key in p.variables) { if (index(VARIABLES, key) < 0 || seen[key]) return false; seen[key] = true; }
	if ((p.selector == 'persist-byte' || p.selector == 'dual-flag') ? length(p.variables) != 0 : length(p.variables) == 0) return false;
	for (let i = 0; i < 2; i++) {
		let slot = p.slots[i];
		if ((!slot.kernel && !slot.root) || type(slot.volume) != 'int' || slot.volume < 0 || slot.volume > 127 || slot.id != i + 1 || type(slot.values) != 'array' || length(slot.values) != length(p.variables) ||
			(slot.kernel != null && !node_name(slot.kernel)) || (slot.root != null && !node_name(slot.root)) ||
			(slot.labelOffset != null && index([32, 64, 192], slot.labelOffset) < 0) ||
			((p.selector == 'persist-byte' || p.selector == 'dual-flag') && (type(slot.flag) != 'int' || slot.flag < 0 || slot.flag > 255))) return false;
		for (let v in slot.values) if (v != null && (type(v) != 'string' || length(v) > 256 || index(v, '\u0000') >= 0 || index(v, '\r') >= 0 || index(v, '\n') >= 0)) return false;
	}
	return true;
}
function profile(c, board) {
	let doc = parse_json(read(c, PROFILES));
	if (doc?.format != 1) return null;
	for (let p in type(doc?.profiles) == 'array' ? doc.profiles : [])
		if (valid_profile(p) && index(p.boards, board) >= 0) return p;
	return null;
}
function partitions(c) {
	let out = {};
	for (let line in split(read(c, '/proc/mtd') ?? '', '\n')) {
		let m = match(trim(line), /^mtd([0-9]+): [0-9a-fA-F]+ [0-9a-fA-F]+ "([^"]+)"$/s);
		if (m) out['mtd' + m[1]] = m[2];
	}
	return out;
}
function chunk(c, device, offset, size) {
	if (!node_name(device) || offset < 0 || offset > 4096 || size > 4096) return null;
	let path = '/dev/' + device;
	if (index(device, 'mtd') == 0 && stat(c.root + path + 'ro')) path += 'ro';
	let f = open(c.root + path, 'r');
	if (!f) return null;
	f.seek(offset);
	let value = f.read(size);
	f.close();
	return value;
}
function text(value) {
	let out = '';
	for (let i = 0; i < length(value ?? ''); i++) {
		let byte = ord(value, i);
		if (byte == 0) break;
		if (byte >= 32 && byte < 127) out += substr(value, i, 1);
	}
	return trim(out);
}
function env_value(c, kind, key) {
	let tool = kind == 'system-env' ? '/usr/sbin/fw_printsys' : '/usr/sbin/fw_printenv';
	let res = c.exec([tool, '-n', key]);
	let out = trim(res.out ?? '');
	if (res.rc == 0 && length(out) <= 256 && index(out, '\u0000') < 0 && index(out, '\r') < 0 && index(out, '\n') < 0) return { ok: true, value: out };
	if (res.rc == 1 && out == `## Error: "${key}" not defined`) return { ok: true, value: null };
	return { ok: false };
}
function find_label(mtd, label) {
	for (let device, name in mtd) if (name == label) return device;
	return null;
}
function flag_device(c, p, mtd) {
	return find_label(mtd, p.selector == 'persist-byte' ? 'persist' : '0:dual_flag');
}
// Public Qualcomm bootconfig binary format: 12-byte header, up to sixteen
// 20-byte entries (16-byte name + little-endian primary selector), end magic.
// Stock format reference: OpenWrt ipq50xx lib/functions/bootconfig.sh.
function le32(bytes, offset) {
	if (length(bytes ?? '') < offset + 4) return null;
	return ord(bytes, offset) + ord(bytes, offset + 1) * 256 + ord(bytes, offset + 2) * 65536 + ord(bytes, offset + 3) * 16777216;
}
function bootconfig_fields(bytes) {
	if (length(bytes ?? '') != 336 || index([160, 161], ord(bytes, 0)) < 0 ||
		ord(bytes, 1) != 161 || ord(bytes, 2) != 162 || ord(bytes, 3) != 163 ||
		ord(bytes, 332) != 176 || ord(bytes, 333) != 177 || ord(bytes, 334) != 178 || ord(bytes, 335) != 179) return null;
	let count = le32(bytes, 8);
	if (count < 2 || count > 16) return null;
	let fields = {};
	for (let i = 0; i < count; i++) {
		let offset = 12 + i * 20;
		let name = text(substr(bytes, offset, 16));
		if (name == '0:HLOS' || name == 'rootfs') {
			if (name in fields || index([0, 1], le32(bytes, offset + 16)) < 0) return null;
			fields[name] = { offset: offset + 16, value: le32(bytes, offset + 16) };
		}
	}
	if (!fields['0:HLOS'] || !fields.rootfs || fields['0:HLOS'].value != fields.rootfs.value) return null;
	return fields;
}
function bootconfig_state(c, mtd) {
	let value = null;
	for (let label in ['0:bootconfig', '0:bootconfig1']) {
		let device = find_label(mtd, label);
		let fields = device ? bootconfig_fields(chunk(c, device, 0, 336)) : null;
		if (!fields || (value != null && value != fields.rootfs.value)) return null;
		value = fields.rootfs.value;
	}
	return value;
}
function set_bootconfig(c, mtd, value) {
	let dir = mkdtemp(c.root + '/tmp/nuci-bootconfig-XXXXXX');
	if (!dir) return false;
	let copies = [];
	let success = false;
	let perform = () => {
		for (let label in ['0:bootconfig', '0:bootconfig1']) {
			let device = find_label(mtd, label);
			let bytes = device ? chunk(c, device, 0, 336) : null;
			let fields = bootconfig_fields(bytes);
			if (!fields) return false;
			let original = dir + '/' + device + '.original';
			if (!writefile(original, bytes)) return false;
			for (let name in ['0:HLOS', 'rootfs']) {
				let off = fields[name].offset;
				bytes = substr(bytes, 0, off) + sprintf('%c%c%c%c', value, 0, 0, 0) + substr(bytes, off + 4);
			}
			let updated = dir + '/' + device + '.updated';
			if (!writefile(updated, bytes)) return false;
			push(copies, { original, updated, target: c.root + '/dev/' + device });
		}
		let rc = 0;
		for (let copy in copies) if (c.exec(['/sbin/mtd', 'write', copy.updated, copy.target]).rc != 0) { rc = 1; break; }
		success = rc == 0 && bootconfig_state(c, mtd) == value;
		if (!success) for (let copy in copies) c.exec(['/sbin/mtd', 'write', copy.original, copy.target]);
		return success;
	};
	try { success = perform(); } catch (e) { success = false; }
	for (let path in glob(dir + '/*') ?? []) unlink(path);
	rmdir(dir);
	return success;
}

function selected(c, p, mtd) {
	if (p.selector == 'persist-byte' || p.selector == 'dual-flag') {
		let device = flag_device(c, p, mtd);
		let bytes = device ? chunk(c, device, p.selector == 'persist-byte' ? 4 : 0, 1) : null;
		if (length(bytes ?? '') != 1) return null;
		for (let slot in p.slots) if (ord(bytes, 0) == slot.flag) return slot.id;
		return null;
	}
	let values = [];
	for (let key in p.variables) {
		let value = env_value(c, p.selector, key);
		if (!value.ok) return null;
		push(values, value.value);
	}
	for (let slot in p.slots) {
		let matches = true;
		for (let i = 0; i < length(values); i++) if (values[i] != slot.values[i]) matches = false;
		if (matches) return slot.id;
	}
	return null;
}
function active(c, p) {
	let cmd = trim(read(c, '/proc/cmdline') ?? '');
	// eMMC devices keep rootfs immediately after the kernel partition.
	for (let s in p.slots) if (s.kernel && match(s.kernel, /^mmcblk[0-9]+p[0-9]+$/s)) {
		let m = match(s.kernel, /^(mmcblk[0-9]+p)([0-9]+)$/s);
		let root = m[1] + (+m[2] + 1);
		if (match(cmd, regexp(`(^| )root=/dev/${root}( |$)`, 's'))) return s.id;
	}
	let root = match(cmd, /root=(\/dev\/)?ubi(block)?([0-9]+)[:_]/s);
	let files = root ? [c.root + '/sys/class/ubi/ubi' + root[3] + '/mtd_num'] : glob(c.root + '/sys/class/ubi/ubi[0-9]*/mtd_num') ?? [];
	let matches = {};
	for (let path in files) {
		let f = open(path, 'r');
		let number = f ? trim(f.read(32) ?? '') : '';
		f?.close();
		if (!match(number, /^[0-9]+$/s)) continue;
		for (let slot in p.slots) if (slot.root == 'mtd' + number || slot.kernel == 'mtd' + number) matches[slot.id] = true;
	}
	let ids = keys(matches);
	return length(ids) == 1 ? +ids[0] : null;
}
function probe(value) {
	let c = ctx(value);
	let board = read_trim(c, '/tmp/sysinfo/board_name') ?? '';
	let p = profile(c, board);
	let result = { board, name: p?.name ?? board, supported: false, reason: 'unknown_board', active: null, selected: null, slots: [], one_way: p?.oneWay ?? null };
	if (!p) return result;
	let mtd = partitions(c);
	result.reason = 'layout';
	for (let slot in p.slots) for (let name in [slot.kernel, slot.root]) if (name) {
		if (!stat(c.root + '/dev/' + name)) return result;
		if (index(name, 'mtd') == 0 && (!mtd[name] || match(mtd[name], /(u-boot|bootloader|u_env|s_env|environment|factory|caldata|bootconfig|persist|dual_flag)/is))) return result;
	}
	let current = selected(c, p, mtd);
	result.selected = current;
	result.active = active(c, p);
	result.reason = 'selector';
	if (current == null) return result;
	if (p.selector == 'bootconfig' && bootconfig_state(c, mtd) != current - 1) return result;
	let description = match(read(c, '/etc/openwrt_release') ?? '', /DISTRIB_DESCRIPTION=['"]([^'"\r\n]+)['"]/s )?.[1] ?? null;
	for (let slot in p.slots) push(result.slots, {
		id: slot.id, selected: current == slot.id, active: result.active == slot.id,
		kernel: slot.kernel, root: slot.root,
		label: slot.kernel && slot.labelOffset != null ? text(chunk(c, slot.kernel, slot.labelOffset, 64)) || null : null,
		firmware: result.active == slot.id ? description : null,
	});
	result.supported = true;
	result.reason = null;
	return result;
}
function cache_dir(c) {
	let path = c.root + CACHE;
	mkdir(path, 448); // 0700; never accept another user's directory or a symlink.
	let st = lstat(path);
	if (!st || st.type != 'directory' || st.uid != stat('/proc/self')?.uid || (st.mode & 63) != 0) return null;
	return path;
}
function cached_details(c) {
	let dir = cache_dir(c);
	let board = read_trim(c, '/tmp/sysinfo/board_name') ?? '';
	let out = [];
	if (!dir) return out;
	for (let bank in [1, 2]) {
		let f = open(dir + '/bank-' + bank + '.json', 'r');
		let data = f ? parse_json(f.read(4096)) : null;
		f?.close();
		if (data?.board == board && data?.bank == bank) push(out, data);
	}
	return out;
}
function inspect(value, bank) {
	let c = ctx(value);
	if (type(bank) != 'int' || index([1, 2], bank) < 0) return STATUS.INVALID_ARGUMENT;
	let st = probe(c);
	if (!st.supported) return STATUS.NOT_SUPPORTED;
	if (job_status(c, NAME).running) return STATUS.PERMISSION_DENIED;
	return start(c, INFO_JOB, [HELPER, 'inspect', `${bank}`]);
}
function release_info(value) {
	let fields = {};
	for (let line in split(value ?? '', '\n')) {
		let m = match(line, /^(DISTRIB_DESCRIPTION|DISTRIB_RELEASE|PRETTY_NAME|NAME|VERSION_ID)=(.*)$/s);
		if (!m) continue;
		let v = trim(m[2]);
		if ((substr(v, 0, 1) == "'" || substr(v, 0, 1) == '"') && substr(v, -1) == substr(v, 0, 1)) v = substr(v, 1, length(v) - 2);
		if (index(v, '\u0000') < 0) fields[m[1]] = substr(v, 0, 512);
	}
	return { description: fields.DISTRIB_DESCRIPTION ?? fields.PRETTY_NAME ?? fields.NAME ?? null, version: fields.DISTRIB_RELEASE ?? fields.VERSION_ID ?? null };
}
function ubi_for(c, device) {
	let index = substr(device, 3);
	for (let path in glob(c.root + '/sys/class/ubi/ubi[0-9]*/mtd_num') ?? []) {
		let f = open(path, 'r'); let number = f ? trim(f.read(32) ?? '') : ''; f?.close();
		if (number == index) return match(path, /\/ubi([0-9]+)\/mtd_num$/s)?.[1];
	}
	return null;
}
function execute_inspect(value, bank) {
	let c = ctx(value);
	if (type(bank) != 'int' || index([1, 2], bank) < 0) return STATUS.INVALID_ARGUMENT;
	let st = probe(c);
	if (!st.supported) return STATUS.NOT_SUPPORTED;
	let p = profile(c, st.board);
	let slot = p.slots[bank - 1];
	let dir = cache_dir(c);
	if (!dir) return STATUS.UNKNOWN_ERROR;
	let result = { board: st.board, bank, description: null, version: null, error: null };
	let attached = false;
	let created = false;
	let mtd = null;
	let volume = null;
	let perform = () => {
		if (st.active == bank) return release_info(read(c, '/etc/openwrt_release') ?? read(c, '/etc/os-release'));
		if (!stat(c.root + '/usr/sbin/unsquashfs')) return { error: 'tools' };
		let root = slot.root;
		if (p.selector == 'bootconfig') root = find_label(partitions(c), bank == st.selected ? 'rootfs' : 'rootfs_1');
		if (!root && slot.kernel && match(slot.kernel, /^mmcblk[0-9]+p[0-9]+$/s)) {
			let parts = match(slot.kernel, /^(mmcblk[0-9]+p)([0-9]+)$/s);
			root = parts[1] + (+parts[2] + 1);
		}
		if (!root || !node_name(root)) return { error: 'format' };
		let device = c.root + '/dev/' + root;
		if (index(root, 'mtd') == 0) {
			let magic = chunk(c, root, 0, 4);
			if (magic == 'UBI#') {
				mtd = root;
				let ubi = ubi_for(c, root);
				if (ubi == null) {
					if (c.exec(['/usr/sbin/ubiattach', '-m', substr(root, 3)]).rc != 0) return { error: 'tools' };
					attached = true; ubi = ubi_for(c, root);
				}
				if (ubi == null) return { error: 'read' };
				let name = read_trim(c, '/sys/class/ubi/ubi' + ubi + '_' + slot.volume + '/name');
				if (index(['rootfs', 'ubi_rootfs', 'squashfs', 'rootfs_1', 'rootfs1', 'rootfs2'], name) < 0) return { error: 'format' };
				volume = '/dev/ubi' + ubi + '_' + slot.volume;
				device = c.root + '/dev/ubiblock' + ubi + '_' + slot.volume;
				if (!stat(device)) {
					if (c.exec(['/usr/sbin/ubiblock', '--create', volume]).rc != 0) return { error: 'tools' };
					created = true;
				}
			} else if (magic == 'hsqs') device = c.root + '/dev/' + replace(root, 'mtd', 'mtdblock');
			else return { error: 'format' };
		}
		for (let path in ['etc/openwrt_release', 'etc/os-release']) {
			let res = c.exec(['/usr/sbin/unsquashfs', '-p', '1', '-mem', '16M', '-cat', device, path]);
			if (res.rc == 0) { let info = release_info(res.out); if (info.description) return info; }
		}
		return { error: 'format' };
	};
	try { result = { ...result, ...perform() }; } catch (e) { result.error = 'read'; }
	if (created && volume) c.exec(['/usr/sbin/ubiblock', '--remove', volume]);
	if (attached && mtd) c.exec(['/usr/sbin/ubidetach', '-m', substr(mtd, 3)]);
	let temp = dir + '/bank-' + bank + '.new';
	if (!writefile(temp, sprintf('%J', result)) || !rename(temp, dir + '/bank-' + bank + '.json')) return STATUS.UNKNOWN_ERROR;
	return STATUS.OK;
}

function status(value) {
	let c = ctx(value);
	return { ...probe(c), poweroff: stat(c.root + '/sbin/poweroff') != null, reboot: stat(c.root + '/sbin/reboot') != null, job: job_status(c, NAME), inspection: job_status(c, INFO_JOB), details: cached_details(c) };
}

function authorize(c, bank, expected, confirm, acknowledge) {
	if ((acknowledge != null && type(acknowledge) != 'bool') || type(bank) != 'int' || index([1, 2], bank) < 0 || type(expected) != 'int' || index([1, 2], expected) < 0 || confirm !== true) return STATUS.INVALID_ARGUMENT;
	let st = probe(c);
	if (!st.supported) return STATUS.NOT_SUPPORTED;
	if (job_status(c, INFO_JOB).running) return STATUS.PERMISSION_DENIED;
	if (st.selected != expected || bank == st.selected) return STATUS.INVALID_ARGUMENT;
	if (st.one_way == bank && acknowledge !== true) return STATUS.PERMISSION_DENIED;
	return st;
}
function select(value, bank, expected, confirm, acknowledge) {
	let c = ctx(value);
	let check = authorize(c, bank, expected, confirm, acknowledge);
	if (type(check) == 'int') return check;
	return start(c, NAME, [HELPER, 'select', `${bank}`, `${expected}`, acknowledge ? '1' : '0']);
}
function poweroff(value, confirm) {
	let c = ctx(value);
	if (confirm !== true) return STATUS.INVALID_ARGUMENT;
	if (job_status(c, INFO_JOB).running) return STATUS.PERMISSION_DENIED;
	if (!stat(c.root + '/sbin/poweroff')) return STATUS.NOT_SUPPORTED;
	return start(c, NAME, [HELPER, 'poweroff']);
}
function reboot(value, confirm) {
	let c = ctx(value);
	if (confirm !== true) return STATUS.INVALID_ARGUMENT;
	if (job_status(c, INFO_JOB).running) return STATUS.PERMISSION_DENIED;
	if (!stat(c.root + '/sbin/reboot')) return STATUS.NOT_SUPPORTED;
	return start(c, NAME, [HELPER, 'reboot']);
}
function execute_reboot(value) {
	let c = ctx(value);
	if (!stat(c.root + '/sbin/reboot')) return STATUS.NOT_SUPPORTED;
	if (c.exec(['/bin/sync']).rc != 0) return STATUS.UNKNOWN_ERROR;
	return c.exec(['/sbin/reboot']).rc == 0 ? STATUS.OK : STATUS.UNKNOWN_ERROR;
}

function write_env(c, p, slot) {
	let script = '';
	for (let i = 0; i < length(p.variables); i++) script += p.variables[i] + (slot.values[i] == null ? '' : ' ' + slot.values[i]) + '\n';
	// A random private directory prevents a local user replacing the input script.
	let dir = mkdtemp(c.root + '/tmp/nuci-boot-env-XXXXXX');
	if (!dir) return false;
	let path = dir + '/environment.script';
	if (!writefile(path, script)) { rmdir(dir); return false; }
	let tool = p.selector == 'system-env' ? '/usr/sbin/fw_setsys' : '/usr/sbin/fw_setenv';
	let result = c.exec([tool, '-s', path]);
	unlink(path);
	rmdir(dir);
	if (result.rc != 0) return false;
	for (let i = 0; i < length(p.variables); i++) {
		let value = env_value(c, p.selector, p.variables[i]);
		if (!value.ok || value.value != slot.values[i]) return false;
	}
	return true;
}
function execute_select(value, bank, expected, acknowledge) {
	let c = ctx(value);
	let check = authorize(c, bank, expected, true, acknowledge);
	if (type(check) == 'int') return check;
	let p = profile(c, check.board);
	let slot = p.slots[bank - 1];
	if (p.selector == 'bootconfig' && !set_bootconfig(c, partitions(c), bank - 1)) return STATUS.UNKNOWN_ERROR;
	if (p.selector == 'persist-byte' || p.selector == 'dual-flag') {
		let device = flag_device(c, p, partitions(c));
		let f = open(c.root + '/dev/' + replace(device, 'mtd', 'mtdblock'), 'r+');
		if (!f) return STATUS.UNKNOWN_ERROR;
		f.seek(p.selector == 'persist-byte' ? 4 : 0);
		let written = f.write(sprintf('%c', slot.flag));
		f.close();
		if (written != 1 || selected(c, p, partitions(c)) != bank) return STATUS.UNKNOWN_ERROR;
	} else if (!write_env(c, p, slot)) {
		// A failed/readback-mismatched write must never be followed by reboot.
		write_env(c, p, p.slots[expected - 1]);
		if (p.selector == 'bootconfig') set_bootconfig(c, partitions(c), expected - 1);
		return STATUS.UNKNOWN_ERROR;
	}
	if (c.exec(['/bin/sync']).rc != 0) return STATUS.UNKNOWN_ERROR;
	return c.exec(['/sbin/reboot']).rc == 0 ? STATUS.OK : STATUS.UNKNOWN_ERROR;
}
function execute_poweroff(value) {
	let c = ctx(value);
	if (!stat(c.root + '/sbin/poweroff')) return STATUS.NOT_SUPPORTED;
	if (c.exec(['/bin/sync']).rc != 0) return STATUS.UNKNOWN_ERROR;
	return c.exec(['/sbin/poweroff']).rc == 0 ? STATUS.OK : STATUS.UNKNOWN_ERROR;
}
export { valid_profile, probe, status, select, poweroff, execute_select, execute_poweroff, reboot, execute_reboot, bootconfig_fields, inspect, execute_inspect, release_info };
