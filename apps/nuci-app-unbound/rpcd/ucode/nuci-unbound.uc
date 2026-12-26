// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, service, stats, read_file, write_file } from 'nuci.app.unbound';

const bus = connect(null, 3000);

return {
	'nuci.unbound': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus, uci: cursor() })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		},
		stats: {
			args: {},
			call: () => stats({ ubus: bus })
		},
		read_file: {
			args: { name: 'srv' },
			call: (args) => read_file(null, args.name)
		},
		write_file: {
			args: { name: 'srv', content: '' },
			call: (args) => write_file(null, args.name, args.content)
		}
	})
};
