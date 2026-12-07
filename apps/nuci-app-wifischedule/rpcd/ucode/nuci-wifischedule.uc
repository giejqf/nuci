// SPDX-License-Identifier: Apache-2.0
'use strict';

import { methods } from 'nuci.rpc';
import { status, action } from 'nuci.app.wifischedule';

return {
	'nuci.wifischedule': methods({
		status: {
			args: {},
			call: () => status(null)
		},
		action: {
			args: { op: 'cron' },
			call: (args) => action(null, args.op)
		}
	})
};
