// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, rules, write_rules, service } from 'nuci.app.qosify';

const bus = connect(null, 2000);

return {
	'nuci.qosify': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		rules: {
			args: {},
			call: () => rules(null)
		},
		write_rules: {
			args: { content: '' },
			call: (args) => write_rules(null, args.content)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
