// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, get_custom, write_custom, service } from 'nuci.app.tor';

const bus = connect(null, 3000);

return {
	'nuci.tor': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus, uci: cursor() })
		},
		get_custom: {
			args: {},
			call: () => get_custom(null)
		},
		write_custom: {
			args: { content: '' },
			call: (args) => write_custom(null, args.content)
		},
		service: {
			args: { action: 'start', target: 'tor' },
			call: (args) => service(null, args.action, args.target)
		}
	})
};
