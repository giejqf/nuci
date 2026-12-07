// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import {
	status,
	template,
	write_template,
	service,
	disconnect,
	hash_password
} from 'nuci.app.ocserv';

const bus = connect();

return {
	'nuci.ocserv': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		template: {
			args: {},
			call: () => template(null)
		},
		write_template: {
			args: { content: '' },
			call: (args) => write_template(null, args.content)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		},
		disconnect: {
			args: { id: 0 },
			call: (args) => disconnect(null, args.id)
		},
		hash_password: {
			args: { username: '', password: '' },
			call: (args) => hash_password(null, args.username, args.password)
		}
	})
};
