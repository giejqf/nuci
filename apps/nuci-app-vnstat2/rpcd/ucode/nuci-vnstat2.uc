// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, traffic, graph, remove_iface, reset_iface, service } from 'nuci.app.vnstat2';

const bus = connect(null, 3000);

return {
	'nuci.vnstat2': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		traffic: {
			args: { iface: 'br-lan', period: 'day' },
			call: (args) => traffic(null, args.iface, args.period)
		},
		graph: {
			args: { iface: 'br-lan', mode: 's', dark: false },
			call: (args) => graph(null, args.iface, args.mode, args.dark)
		},
		remove_iface: {
			args: { iface: 'br-lan' },
			call: (args) => remove_iface(null, args.iface)
		},
		reset_iface: {
			args: { iface: 'br-lan' },
			call: (args) => reset_iface(null, args.iface)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
