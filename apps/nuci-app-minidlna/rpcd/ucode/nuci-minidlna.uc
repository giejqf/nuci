// SPDX-License-Identifier: Apache-2.0
//
// nuci.minidlna — DLNA media server state, service actions and rescan
// (nuci-app-minidlna).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, service, rescan } from 'nuci.app.minidlna';

return {
	'nuci.minidlna': methods({
		status: {
			call: () => {
				// procd is not hosted by rpcd: a synchronous call cannot deadlock.
				let bus = connect();
				let res = status({ ubus: bus, uci: cursor() });
				bus?.disconnect();
				return res;
			}
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		},
		rescan: { call: () => rescan({ uci: cursor() }) }
	})
};
