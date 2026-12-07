// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, log, service } from 'nuci.app.privoxy';

return {
	'nuci.privoxy': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor() })
		},
		log: {
			args: {},
			call: () => log({ uci: cursor() })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
