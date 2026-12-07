// SPDX-License-Identifier: Apache-2.0
'use strict';

import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { status, cert_status, generate_cert, service } from 'nuci.app.weechat';

const bus = connect(null, 3000);

return {
	'nuci.weechat': methods({
		status: {
			args: {},
			call: () => status({ ubus: bus })
		},
		cert_status: {
			args: { path: '' },
			call: (args) => cert_status(null, args.path)
		},
		generate_cert: {
			args: { cn: 'OpenWrt', san: '', path: '' },
			call: (args) => generate_cert(null, args.cn, args.san, args.path)
		},
		service: {
			args: { action: 'start' },
			call: (args) => service(null, args.action)
		}
	})
};
