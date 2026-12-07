// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, generate_key, service } from 'nuci.app.sshtunnel';

const bus = connect(null, 3000);

return {
	'nuci.sshtunnel': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		generate_key: {
			args: { name: 'id_ed25519' },
			call: (args) => generate_key(null, args.name)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
