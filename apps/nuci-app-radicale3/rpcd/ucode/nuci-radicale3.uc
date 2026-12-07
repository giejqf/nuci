// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, encrypt, service } from 'nuci.app.radicale3';

const bus = connect(null, 3000);

return {
	'nuci.radicale3': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		encrypt: {
			args: { method: 'sha512', password: '' },
			call: (args) => encrypt(null, args.method, args.password)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
