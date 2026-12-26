// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, log, service } from 'nuci.app.travelmate';

const bus = connect(null, 3000);

return {
	'nuci.travelmate': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus, uci: cursor() })
		},
		log: {
			args: {},
			call: () => log(null)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
