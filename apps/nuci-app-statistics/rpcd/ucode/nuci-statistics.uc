// SPDX-License-Identifier: Apache-2.0
//
// nuci.statistics — collectd's stored data (RRD), service state and
// start/stop (nuci-app-statistics).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, sources, series, service } from 'nuci.app.statistics';

return {
	'nuci.statistics': methods({
		status: {
			call: () => {
				// procd is not hosted by rpcd: a synchronous call cannot deadlock.
				let bus = connect();
				let res = status({ ubus: bus, uci: cursor() });
				bus?.disconnect();
				return res;
			}
		},
		sources: {
			call: () => sources({ uci: cursor() })
		},
		series: {
			args: { plugin: 'cpu', instance: '0', type: 'cpu', since: 3600, points: 240 },
			call: (args) => series({ uci: cursor() }, args)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
