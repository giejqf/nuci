// SPDX-License-Identifier: Apache-2.0
'use strict';

import { test, eq, done } from 'harness';
import { preview, ruleset } from 'nuci.firewall';

test('preview runs fw4 print and bounds the output', () => {
	let ran = [];
	eq(preview({ run: (argv) => (push(ran, argv), 'table inet fw4 {}\n') }), { text: 'table inet fw4 {}\n', truncated: false });
	eq(ran, [ [ 'fw4', '-q', 'print' ] ]);
	let limit;
	let big = preview({ run: (argv, max) => { limit = max; return sprintf(`%${max}s`, 'x'); } });
	eq([ length(big.text), big.truncated ], [ 512 * 1024, true ]);
	eq(limit, 512 * 1024 + 1, 'no more is read than needed');
	eq(preview({ run: () => null }), 9);
});

test('ruleset lists the live nftables ruleset', () => {
	let ran = [];
	ruleset({ run: (argv) => (push(ran, argv), '') });
	eq(ran, [ [ 'nft', 'list', 'ruleset' ] ]);
});

done();
