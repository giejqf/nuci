// SPDX-License-Identifier: Apache-2.0
'use strict';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service, check } from 'nuci.app.adblock_fast';

return {
	'nuci.adblock-fast': methods({
		status: { call: () => {
			let bus = connect();
			let result = status({ ubus: bus });
			bus?.disconnect();
			return result;
		} },
		service: { args: { action: 'start', timeout: 60 }, call: a => service(null, a.action, a.timeout) },
		check: { args: { domain: 'example.org' }, call: a => check(null, a.domain) }
	})
};
