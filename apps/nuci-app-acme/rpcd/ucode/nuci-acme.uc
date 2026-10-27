// SPDX-License-Identifier: Apache-2.0
//
// nuci.acme — ACME certificate state, DNS providers and renewal jobs
// (nuci-app-acme).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, providers, renew, abort, schedule } from 'nuci.app.acme';

return {
	'nuci.acme': methods({
		status: {
			call: () => {
				// procd is not hosted by rpcd: a synchronous call cannot deadlock.
				let bus = connect();
				let res = status({ ubus: bus, uci: cursor() });
				bus?.disconnect();
				return res;
			}
		},
		providers: { call: () => providers() },
		renew: { call: () => renew({ uci: cursor() }) },
		abort: { call: () => abort() },
		schedule: {
			args: { enable: true },
			call: (args) => schedule(null, args.enable)
		}
	})
};
