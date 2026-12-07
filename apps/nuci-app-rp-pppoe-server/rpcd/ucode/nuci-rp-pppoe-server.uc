// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.rp_pppoe_server';

const bus = connect(null, 3000);

return {
	'nuci.rp-pppoe-server': methods({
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
