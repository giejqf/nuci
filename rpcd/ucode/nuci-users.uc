// SPDX-License-Identifier: Apache-2.0
//
// nuci.users — non-root NuCI users and their ACL groups (ADR-0006).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { groups, list, create, update, set_password, remove } from 'nuci.users';

const ctx = () => ({ uci: cursor() });
let bus = null;

// rpcd fixes a session's rights at login. End the user's sessions, so that a
// deleted user, a smaller role or a new password takes effect at once. rpcd
// itself hosts `session`: only deferred calls (AGENTS.md §3.1).
function end_sessions(req, res) {
	if (type(res) == 'int')
		return res;

	let sids = [];

	function next() {
		let sid = shift(sids);

		if (sid == null)
			return req.reply(res);

		bus.defer('session', 'destroy', { ubus_rpc_session: sid }, next);
	}

	bus ??= connect();

	return bus.defer('session', 'list', {}, next, (s) => {
		if (s?.data?.username == res.username)
			push(sids, s.ubus_rpc_session);
	});
}

return {
	'nuci.users': methods({
		list: { call: () => list(ctx()) },
		groups: { call: () => ({ groups: groups() }) },
		create: {
			args: { username: '', password: '', read: [], write: [] },
			call: (args) => create(ctx(), args)
		},
		update: {
			args: { username: '', read: [], write: [] },
			call: (args, req) => end_sessions(req, update(ctx(), args))
		},
		set_password: {
			args: { username: '', password: '' },
			call: (args, req) => end_sessions(req, set_password(ctx(), args))
		},
		delete: {
			args: { username: '' },
			call: (args, req) => end_sessions(req, remove(ctx(), args))
		}
	})
};
