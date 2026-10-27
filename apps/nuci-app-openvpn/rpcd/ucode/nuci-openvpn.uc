// SPDX-License-Identifier: Apache-2.0
//
// nuci.openvpn — OpenVPN instances: state from procd and the log, service
// actions as a job, and the files in /etc/openvpn (nuci-app-openvpn).

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { status, instance_log, service, files, file_read, file_write, file_delete, genkey } from 'nuci.app.openvpn';

return {
	'nuci.openvpn': methods({
		status: {
			call: () => {
				// procd is not hosted by rpcd: a synchronous call cannot deadlock.
				let bus = connect();
				let res = status({ ubus: bus, uci: cursor() });
				bus?.disconnect();
				return res;
			}
		},
		log: { args: { name: 'srv' }, call: (args) => instance_log(null, args.name) },
		service: {
			args: { action: 'start', name: 'srv' },
			call: (args) => service({ uci: cursor() }, args.action, args.name)
		},
		files: { call: () => files() },
		file_read: { args: { name: 'client.ovpn' }, call: (args) => file_read(null, args.name) },
		file_write: {
			args: { name: 'client.ovpn', content: '' },
			call: (args) => file_write(null, args.name, args.content)
		},
		file_delete: { args: { name: 'client.ovpn' }, call: (args) => file_delete(null, args.name) },
		genkey: {
			args: { name: 'ta.key', kind: 'tls-crypt' },
			call: (args) => genkey(null, args.name, args.kind)
		}
	})
};
