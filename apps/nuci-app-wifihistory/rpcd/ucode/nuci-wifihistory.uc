// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, poll, clear, service } from 'nuci.app.wifihistory';

const bus = connect(null, 3000);

return {
	'nuci.wifihistory': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		poll: {
			args: {},
			call: () => poll(null)
		},
		clear: {
			args: {},
			call: () => clear(null)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
