// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, login_url, apply_prefs, action, service } from 'nuci.app.tailscale_community';

const bus = connect(null, 3000);

return {
	'nuci.tailscale-community': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		login_url: {
			args: {},
			call: () => login_url(null)
		},
		apply_prefs: {
			args: {
				accept_routes: false,
				advertise_exit_node: false,
				advertise_routes: [],
				exit_node: '',
				exit_node_allow_lan_access: false,
				shields_up: false,
				ssh: false,
				run_webclient: false,
				snat_subnet_routes: true,
				accept_dns: true
			},
			call: (args) => apply_prefs(null, args)
		},
		action: {
			args: { op: 'down' },
			call: (args) => action(null, args.op)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
