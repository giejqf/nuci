// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.usteer';

const bus = connect(null, 2000);

return {
	'nuci.usteer': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
