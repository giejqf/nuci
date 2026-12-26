// SPDX-License-Identifier: Apache-2.0
//
// The logic behind nuci.example. It takes a context instead of touching the
// system itself, so that host tests can pass their own (rpcd/test/).
'use strict';

import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';

const KINDS = [ 'computer', 'phone', 'media' ];
const MAX_DEVICES = 100;
const MAX_TEXT = 160;

// The `s` flag makes ^ and $ mean the whole text. Without it they match at
// every line, and "5\nanything" would pass.
function number(v) {
	return type(v) == 'string' && match(v, /^(0|[1-9][0-9]{0,6})$/s) ? +v : null;
}

// The applied configuration, not what is staged in the browser. Name what a
// method returns: a whole section would include the password.
function devices(ctx) {
	let list = [];
	context(ctx).uci?.foreach('nuci_example', 'device', (s) => {
		if (length(list) < MAX_DEVICES)
			push(list, {
				id: s['.name'],
				name: s.name ?? '',
				kind: s.kind in KINDS ? s.kind : 'other',
				address: s.address ?? '',
				quota: number(s.quota)
			});
	});
	return { devices: list };
}

// The page checks its input too, but anybody with a session can call this.
function echo(text) {
	if (type(text) != 'string' || length(text) > MAX_TEXT || match(text, /[[:cntrl:]]/s))
		return STATUS.INVALID_ARGUMENT;
	return { text, bytes: length(text) };
}

export { devices, echo };
