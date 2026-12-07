// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, template, write_template, service } from 'nuci.app.samba4';

const bus = connect(null, 3000);

return {
	'nuci.samba4': methods({
		status: {
			args: {},
			call: () => status({ uci: cursor(), ubus: bus })
		},
		template: {
			args: {},
			call: () => template(null)
		},
		write_template: {
			args: { content: '' },
			call: (args) => write_template(null, args.content)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
