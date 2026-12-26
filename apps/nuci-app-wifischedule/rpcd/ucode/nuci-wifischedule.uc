// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, action } from 'nuci.app.wifischedule';

return {
	'nuci.wifischedule': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor() })
		},
		action: {
			args: { op: 'cron' },
			call: (args) => action(null, args.op)
		}
	})
};
