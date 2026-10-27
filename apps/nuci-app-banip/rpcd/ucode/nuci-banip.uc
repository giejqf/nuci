// SPDX-License-Identifier: Apache-2.0
//
// nuci.banip — IP blocking with banIP (nuci-app-banip). banIP's own actions
// run as detached jobs ("banip", "banip-report", "banip-search").

'use strict';

import { methods } from 'nuci.rpc';
import { status, feeds, countries, lists, run, set_list, report, log, search, content } from 'nuci.app.banip';

return {
	'nuci.banip': methods({
		status: { call: () => status() },
		feeds: { call: () => feeds() },
		countries: { call: () => countries() },
		lists: { call: () => lists() },
		report: { call: () => report() },
		log: { call: () => log() },
		run: { args: { action: 'reload' }, call: (args) => run(null, args.action) },
		set_list: {
			args: { list: 'allow', lines: [] },
			call: (args) => set_list(null, args.list, args.lines)
		},
		search: { args: { ip: '192.0.2.1' }, call: (args) => search(null, args.ip) },
		content: {
			args: { set: 'blocklist.v4', hits: false },
			call: (args) => content(null, args.set, args.hits)
		}
	})
};
