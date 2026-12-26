// SPDX-License-Identifier: Apache-2.0
//
// fw4 helpers for nuci.firewall: the ruleset fw4 would generate from the
// committed config (`fw4 print`) and the live one (`nft list ruleset`).

'use strict';

import { context } from 'nuci.util';

const MAX = 512 * 1024;

// The output of `argv` as { text, truncated }, or a ubus status code. A large
// blocklist makes the live ruleset tens of megabytes: never read all of it.
function bounded(ctx, argv) {
	let text = context(ctx).run(argv, MAX + 1);

	if (text == null)
		return 9;

	return (length(text) > MAX) ? { text: substr(text, 0, MAX), truncated: true } : { text, truncated: false };
}

function preview(ctx) {
	return bounded(ctx, [ 'fw4', '-q', 'print' ]);
}

function ruleset(ctx) {
	return bounded(ctx, [ 'nft', 'list', 'ruleset' ]);
}

export { preview, ruleset };
