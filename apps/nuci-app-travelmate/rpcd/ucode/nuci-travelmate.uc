// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, log, setup, service } from 'nuci.app.travelmate';

const bus = connect(null, 3000);

return {
	'nuci.travelmate': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		log: {
			args: {},
			call: () => log(null)
		},
		setup: {
			args: { iface: 'trm_wwan', zone: 'wan', metric: '100' },
			call: (args) => setup(null, args.iface, args.zone, args.metric)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
