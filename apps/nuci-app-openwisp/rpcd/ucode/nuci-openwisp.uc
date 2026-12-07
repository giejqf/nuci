// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.openwisp';

const bus = connect();

return {
	'nuci.openwisp': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
