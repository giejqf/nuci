// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, log, service, regenerate_key } from 'nuci.app.rustdesk_server';

const bus = connect(null, 3000);

return {
	'nuci.rustdesk-server': methods({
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
		},
		regenerate_key: {
			args: {},
			call: () => regenerate_key(null)
		}
	})
};
