// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, nic_create, nic_delete, service } from 'nuci.app.softether';

const bus = connect(null, 3000);

return {
	'nuci.softether': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		nic_create: {
			args: { name: '' },
			call: (args) => nic_create(null, args.name)
		},
		nic_delete: {
			args: { name: '' },
			call: (args) => nic_delete(null, args.name)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
