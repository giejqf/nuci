// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, service } from 'nuci.app.mosquitto';

const bus = connect();

function ctx() {
	// procd (service) and netifd (network.interface) live outside rpcd.
	return { uci: cursor(), ubus: bus };
}

return {
	'nuci.mosquitto': methods({
		status: {
			args: {},
			call: () => status(ctx()),
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(ctx(), args.action),
		},
	}),
};
