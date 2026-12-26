// SPDX-License-Identifier: Apache-2.0
'use strict';
import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, setup, service, log } from 'nuci.app.openlist';

return {
	'nuci.openlist': methods({
		log: { call: () => log(null) },
		setup: { call: () => setup({ uci: cursor() }) },
		status: {
			call: () => {
				// procd is outside rpcd; this synchronous call cannot deadlock.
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
