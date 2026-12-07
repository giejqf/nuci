// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, get_file, write_file, service } from 'nuci.app.squid';

const bus = connect(null, 3000);

return {
	'nuci.squid': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus, uci: cursor() })
		},
		get_file: {
			args: { target: 'config_file' },
			call: (args) => get_file({ uci: cursor() }, args.target)
		},
		write_file: {
			args: { target: 'config_file', content: '' },
			call: (args) => write_file({ uci: cursor() }, args.target, args.content)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
