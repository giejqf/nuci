// SPDX-License-Identifier: Apache-2.0
//
// nuci.mwan3 — multi-WAN state (interfaces, policies, log) and service
// actions (nuci-app-mwan3).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.mwan3';

return {
	'nuci.mwan3': methods({
		status: {
			call: () => {
				// procd and netifd are not hosted by rpcd: synchronous calls cannot deadlock.
				let bus = connect();
				let res = status({ ubus: bus, uci: cursor() });
				bus?.disconnect();
				return res;
			}
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
