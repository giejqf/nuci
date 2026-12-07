// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods, STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';
import { action, create, config_get, config_set, settings, status } from 'nuci.app.lxc';

let bus = connect();
function ctx() { return { uci: cursor() }; }

// Unrestricted native LXC configs can run host-side hooks. Limit lifecycle
// operations to the root account even if an app ACL is delegated.
function root_only(handler) {
	return (args, req) => {
		let sid = args.ubus_rpc_session;
		if (type(sid) != 'string' || !match(sid, /^[0-9a-f]{32}$/))
			return STATUS.PERMISSION_DENIED;
		return bus.defer('session', 'list', { ubus_rpc_session: sid }, (rc, info) => {
			if (rc || info?.data?.username != 'root') return req.error(STATUS.PERMISSION_DENIED);
			let out = handler(ctx(), args);
			return type(out) == 'int' ? req.error(out) : req.reply(out);
		});
	};
}

return { 'nuci.lxc': methods({
	status: { call: () => status(ctx()) },
	details: { args: { ubus_rpc_session: '' }, call: root_only(c => ({
		job: job_status(c, 'lxc'), catalog: job_status(c, 'lxc-catalog')
	})) },
	catalog: { args: { ubus_rpc_session: '' }, call: root_only(c =>
		settings(c).valid ? start(c, 'lxc-catalog', ['/usr/libexec/nuci/lxc-job', 'catalog']) : STATUS.INVALID_ARGUMENT) },
	action: { args: { ubus_rpc_session: '', name: '', action: '' },
		call: root_only((c, a) => action(c, a.name, a.action)) },
	create: { args: { ubus_rpc_session: '', name: '', distribution: '', release: '', variant: '' },
		call: root_only(create) },
	config_get: { args: { ubus_rpc_session: '', name: '' }, call: root_only((c, a) => config_get(c, a.name)) },
	config_set: { args: { ubus_rpc_session: '', name: '', text: '', revision: '' },
		call: root_only((c, a) => config_set(c, a.name, a.text, a.revision)) },
}) };
