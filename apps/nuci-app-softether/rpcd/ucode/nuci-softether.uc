// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { account, status, nic_create, nic_delete, service } from 'nuci.app.softether';

const bus = connect();

// rpcd runs the program and answers later: other requests do not wait.
const ctx = {
	ubus: bus,
	exec: (argv, done) => bus.defer('file', 'exec', {
		command: argv[0],
		params: slice(argv, 1)
	}, (rc, data) => done(rc ? null : data?.stdout))
};

return {
	'nuci.softether': methods({
		status: {
			args: {},
			call: (args, req) => status(ctx, (out) => req.reply(out))
		},
		account: {
			args: { name: '' },
			call: (args, req) => account(ctx, args.name, (out) => req.reply(out))
		},
		nic_create: {
			args: { name: '' },
			call: (args, req) => nic_create(ctx, args.name, (out) => req.reply(out))
		},
		nic_delete: {
			args: { name: '' },
			call: (args, req) => nic_delete(ctx, args.name, (out) => req.reply(out))
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(ctx, args.action)
		}
	})
};
