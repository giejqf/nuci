// SPDX-License-Identifier: Apache-2.0
//
// The ubus object nuci.example. rpcd checks the types given in `args`.
'use strict';

import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { devices, echo } from 'nuci.app.example';

return {
	'nuci.example': methods({
		devices: {
			args: {},
			call: () => devices({ uci: cursor() })
		},
		echo: {
			args: { text: '' },
			call: (args) => echo(args.text)
		}
	})
};
