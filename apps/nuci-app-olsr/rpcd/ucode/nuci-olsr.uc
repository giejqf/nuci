// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, info, service } from 'nuci.app.olsr';

const bus = connect();

return {
	'nuci.olsr': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		info: {
			args: { table: 'all' },
			call: (args) => info({ uci: cursor(), ubus: bus }, args.table)
		},
		service: {
			args: { target: 'olsrd', action: 'start' },
			call: (args) => service(null, args.target, args.action)
		}
	})
};
