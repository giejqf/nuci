// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.nut';

const bus = connect();

return {
	'nuci.nut': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		service: {
			args: { target: 'server', action: 'start' },
			call: (args) => service(null, args.target, args.action)
		}
	})
};
