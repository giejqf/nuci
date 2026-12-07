// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, get_file, write_file, service } from 'nuci.app.smartdns';

const bus = connect(null, 3000);

return {
	'nuci.smartdns': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		get_file: {
			args: { name: 'custom' },
			call: (args) => get_file(null, args.name)
		},
		write_file: {
			args: { name: 'custom', content: '' },
			call: (args) => write_file(null, args.name, args.content)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
