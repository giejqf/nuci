// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, log, service } from 'nuci.app.nextdns';

const bus = connect();

return {
	'nuci.nextdns': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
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
