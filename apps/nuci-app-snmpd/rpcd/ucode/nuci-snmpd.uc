// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, mib, service } from 'nuci.app.snmpd';

const bus = connect(null, 3000);

return {
	'nuci.snmpd': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		mib: {
			args: { name: '' },
			call: (args) => mib(null, args.name)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
