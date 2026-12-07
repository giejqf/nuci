// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.ser2net';

const bus = connect(null, 3000);

return {
	'nuci.ser2net': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
