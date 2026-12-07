// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/swanctl';
const SWANMON = '/usr/sbin/swanmon';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const MAX_SAS = 64;

function run_swanmon(c, subcmd) {
	let raw = c.run([ SWANMON, subcmd ]);
	if (type(raw) != 'string' || trim(raw) == '')
		return { errors: [], data: null };
	let parsed = null;
	try {
		parsed = json(raw);
	} catch (e) {
		return { errors: [ `Invalid JSON from swanmon ${subcmd}` ], data: null };
	}
	let errs = [];
	for (let err in parsed?.errors ?? [])
		if (type(err?.message) == 'string' && err.message != '')
			push(errs, err.message);
	return { errors: errs, data: parsed?.data ?? null };
}

function normalize_sas(raw_sas) {
	let out = [];
	if (type(raw_sas) != 'array')
		return out;
	for (let entry in raw_sas) {
		if (type(entry) != 'object')
			continue;
		for (let name, sa in entry) {
			if (type(sa) != 'object')
				continue;
			let children = [];
			for (let cname, child in sa['child-sas'] ?? {}) {
				push(children, {
					name: cname,
					state: child?.state ?? '',
					mode: child?.mode ?? '',
					protocol: child?.protocol ?? '',
					local_ts: type(child?.['local-ts']) == 'array' ? child['local-ts'] : [],
					remote_ts: type(child?.['remote-ts']) == 'array' ? child['remote-ts'] : [],
					encr_alg: child?.['encr-alg'] ?? '',
					encr_keysize: child?.['encr-keysize'] ?? '',
					bytes_in: +(child?.['bytes-in'] ?? 0),
					bytes_out: +(child?.['bytes-out'] ?? 0),
					life_time: +(child?.['life-time'] ?? 0),
					install_time: +(child?.['install-time'] ?? 0),
					rekey_time: +(child?.['rekey-time'] ?? 0),
					spi_in: child?.['spi-in'] ?? '',
					spi_out: child?.['spi-out'] ?? ''
				});
			}
			push(out, {
				name,
				state: sa?.state ?? '',
				remote_host: sa?.['remote-host'] ?? '',
				version: `${sa?.version ?? ''}`,
				established: +(sa?.established ?? 0),
				reauth_time: +(sa?.['reauth-time'] ?? 0),
				children
			});
			if (length(out) >= MAX_SAS)
				return out;
		}
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${SWANMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]swanctl`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'swanctl' })?.swanctl;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'strongswan-swanctl');
	delete job.log;

	let version = null;
	let stats = null;
	let sas = [];
	let swanmon_errors = [];
	let seen_err = {};

	if (installed && running && !job.running) {
		let v = run_swanmon(c, 'version');
		let s = run_swanmon(c, 'stats');
		let l = run_swanmon(c, 'list-sas');
		for (let list in [ v.errors, s.errors, l.errors ])
			for (let e in list)
				if (!seen_err[e]) {
					seen_err[e] = true;
					push(swanmon_errors, e);
				}
		if (type(v.data) == 'object')
			version = {
				daemon: v.data.daemon ?? 'charon',
				version: v.data.version ?? ''
			};
		if (type(s.data) == 'object')
			stats = {
				uptime_running: s.data.uptime?.running ?? '',
				uptime_since: s.data.uptime?.since ?? '',
				ikesas_total: +(s.data.ikesas?.total ?? 0),
				ikesas_half_open: +(s.data.ikesas?.['half-open'] ?? 0)
			};
		sas = normalize_sas(l.data);
	}

	return {
		installed,
		enabled,
		running,
		pid,
		version,
		stats,
		sas,
		swanmon_errors,
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'strongswan-swanctl', [ INIT, action ]);
}

export { status, service, normalize_sas };
