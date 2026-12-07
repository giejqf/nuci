// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.qos';

return {
	'nuci.qos': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor() })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
