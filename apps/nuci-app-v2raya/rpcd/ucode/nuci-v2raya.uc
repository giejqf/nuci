// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, log, service } from 'nuci.app.v2raya';

const bus = connect(null, 3000);

return {
	'nuci.v2raya': methods({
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
