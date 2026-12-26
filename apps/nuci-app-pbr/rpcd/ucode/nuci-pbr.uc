// SPDX-License-Identifier: Apache-2.0
//
// nuci.pbr — policy based routing state, report and service actions
// (nuci-app-pbr).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, report, service } from 'nuci.app.pbr';

return {
	'nuci.pbr': methods({
		status: {
			call: () => {
				// procd is not hosted by rpcd: a synchronous call cannot deadlock.
				let bus = connect();
				let res = status({ ubus: bus, uci: cursor() });
				bus?.disconnect();
				return res;
			}
		},
		report: {
			args: { refresh: false },
			call: (args) => report(null, args.refresh)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
