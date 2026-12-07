// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.transmission';

const bus = connect(null, 3000);

return {
	'nuci.transmission': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus, uci: cursor() })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
