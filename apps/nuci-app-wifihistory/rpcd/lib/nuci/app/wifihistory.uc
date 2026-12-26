// SPDX-License-Identifier: Apache-2.0
//
// History of the stations seen by the router's access points. The collector
// (/usr/libexec/nuci/wifihistory-poll) writes it, rpcd reads it.
'use strict';

import { glob, lstat, mkdir, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/nuci-wifihistory';
const POLLER = '/usr/libexec/nuci/wifihistory-poll';
// In memory (/var is /tmp): a write every 30 seconds would wear out flash.
const DIR = '/var/lib/nuci-wifihistory';
const FILE = `${DIR}/history.json`;
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
const MAX_BYTES = 524288;
// The newest entries; well below MAX_BYTES, as a cut file would not parse.
const MAX_STATIONS = 500;

function text(v) {
	return type(v) == 'string' ? v : '';
}

function number(v) {
	return type(v) == 'int' ? v : 0;
}

function read_file(c) {
	if (lstat(`${c.root}${DIR}`)?.type != 'directory' || lstat(`${c.root}${FILE}`)?.type != 'file')
		return '';
	return readfile(`${c.root}${FILE}`, MAX_BYTES) ?? '';
}

function parse(raw) {
	try {
		let parsed = json(raw);
		return type(parsed) == 'object' ? parsed : {};
	} catch (e) {
		return {};
	}
}

function save(c, history) {
	let dir = `${c.root}${DIR}`, file = `${c.root}${FILE}`;
	if (!lstat(dir))
		mkdir(dir, 0o755);
	if (lstat(dir)?.type != 'directory' || (lstat(file)?.type ?? 'file') != 'file')
		return false;
	let tmp = `${file}.tmp`;
	unlink(tmp);
	if (writefile(tmp, sprintf('%J\n', history)) != null && rename(tmp, file))
		return true;
	unlink(tmp);
	return false;
}

function newest(history) {
	let list = filter(values(history), (e) => type(e) == 'object' && text(e.mac) != '');
	return sort(list, (a, b) => number(b.last_seen) - number(a.last_seen));
}

// MAC -> { ip, name } from dnsmasq's lease file.
function lease_hints(c) {
	let hints = {};
	for (let line in split(readfile(`${c.root}/tmp/dhcp.leases`, 131072) ?? '', '\n')) {
		let field = split(line, ' ');
		if (length(field) >= 4)
			hints[uc(field[1])] = { ip: field[2], name: field[3] == '*' ? '' : field[3] };
	}
	return hints;
}

// Adds what the access points see now. Returns false when the radios' state
// is unknown; the history then stays as it is.
function collect(ctx, now) {
	let c = context(ctx);
	let radios = c.ubus?.call('network.wireless', 'status', {});
	if (type(radios) != 'object')
		return false;

	let before = read_file(c);
	let history = parse(before);
	let hints = lease_hints(c);
	let seen = {}, silent = {};
	for (let radio, state in radios)
		for (let ap in type(state?.interfaces) == 'array' ? state.interfaces : []) {
			let ifname = text(ap?.ifname);
			// A client interface lists the access point it uses itself.
			if (ifname == '' || ap.config?.mode == 'sta')
				continue;
			let stations = c.ubus.call('iwinfo', 'assoclist', { device: ifname })?.results;
			if (type(stations) != 'array') {
				silent[ifname] = true;
				continue;
			}
			let network = text(c.ubus.call('iwinfo', 'info', { device: ifname })?.ssid);
			for (let station in stations) {
				let mac = uc(text(station?.mac));
				if (mac == '')
					continue;
				let old = history[mac], hint = hints[mac];
				seen[mac] = true;
				history[mac] = {
					mac,
					hostname: hint?.name || text(old?.hostname),
					ipv4: hint?.ip || text(old?.ipv4),
					network,
					ifname,
					connected: true,
					signal: number(station.signal),
					noise: number(station.noise),
					first_seen: number(old?.first_seen) || now,
					last_seen: now
				};
			}
		}

	let kept = {};
	for (let entry in slice(newest(history), 0, MAX_STATIONS)) {
		// Nothing is known about stations of an interface that gave no answer.
		if (!seen[entry.mac] && !silent[entry.ifname])
			entry.connected = false;
		kept[entry.mac] = entry;
	}
	// Cleared in the meantime: do not bring the old entries back.
	if (read_file(c) != before)
		return true;
	return save(c, kept);
}

function status(ctx) {
	let c = context(ctx);
	let service = c.ubus?.call('service', 'list', { name: 'nuci-wifihistory' })?.['nuci-wifihistory'];
	let job = job_status(c, 'wifihistory');
	let check = job_status(c, 'wifihistory-poll');
	delete job.log;
	delete check.log;
	return {
		installed: !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${POLLER}`)),
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]nuci-wifihistory`) ?? []) > 0,
		running: length(filter(values(service?.instances ?? {}), (i) => i?.running)) > 0,
		history: map(newest(parse(read_file(c))), (e) => ({
			mac: e.mac,
			hostname: text(e.hostname),
			ipv4: text(e.ipv4),
			network: text(e.network),
			ifname: text(e.ifname),
			connected: !!e.connected,
			signal: number(e.signal),
			noise: number(e.noise),
			first_seen: number(e.first_seen),
			last_seen: number(e.last_seen)
		})),
		job,
		check
	};
}

function poll(ctx) {
	return start(context(ctx), 'wifihistory-poll', [ '/usr/bin/ucode', POLLER ]);
}

function clear(ctx) {
	return save(context(ctx), {}) ? { ok: true } : STATUS.PERMISSION_DENIED;
}

function service(ctx, action) {
	if (!(action in ACTIONS))
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'wifihistory', [ INIT, action ]);
}

export { status, collect, poll, clear, service };
