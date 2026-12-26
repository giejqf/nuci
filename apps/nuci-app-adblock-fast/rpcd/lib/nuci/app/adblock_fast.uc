// SPDX-License-Identifier: Apache-2.0
'use strict';
import { glob } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'adblock-fast';
const INIT = '/etc/init.d/adblock-fast';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable', 'pause' ];

function diagnostics(value) {
	if (type(value) != 'array') return [];
	return map(slice(filter(value, item => type(item) == 'object'), 0, 16), item => ({
		code: type(item.code) == 'string' ? substr(item.code, 0, 128) : '',
		info: type(item.info) == 'string' ? substr(item.info, 0, 512) : '',
	}));
}

function status(ctx) {
	let c = context(ctx);
	let data = c.ubus?.call('service', 'list', { name: NAME })?.[NAME]?.data ?? {};
	return {
		state: type(data.status) == 'string' ? substr(data.status, 0, 64) : null,
		message: type(data.message) == 'string' ? substr(data.message, 0, 2048) : '',
		entries: type(data.entries) == 'int' ? data.entries : null,
		backend: type(data.dns) == 'string' ? data.dns : null,
		errors: diagnostics(data.errors),
		warnings: diagnostics(data.warnings),
		version: type(data.version) == 'string' ? data.version : null,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${NAME}`) ?? []) > 0,
		job: job_status(c, NAME),
		check: job_status(c, NAME + '-check'),
	};
}

function service(ctx, action, timeout) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	// On 1.2.4, reload can skip rebuilding when the previous state was successful.
	// The UI's Reload lists action deliberately uses the package's forced download.
	let argv = [ INIT, action == 'reload' ? 'dl' : action ];
	if (action == 'pause') {
		if (type(timeout) != 'int' || timeout < 1 || timeout > 600)
			return STATUS.INVALID_ARGUMENT;
		push(argv, `${timeout}`);
	}
	return start(context(ctx), NAME, argv);
}

function check(ctx, domain) {
	if (type(domain) != 'string' || length(domain) > 253 ||
		!match(domain, /^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$/s))
		return STATUS.INVALID_ARGUMENT;
	for (let label in split(domain, '.'))
		if (length(label) < 1 || length(label) > 63 || !match(label, /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$/s))
			return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), NAME + '-check', [ INIT, 'check', domain ]);
}

export { status, service, check };
