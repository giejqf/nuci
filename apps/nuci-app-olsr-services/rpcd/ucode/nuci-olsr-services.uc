// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { methods } from 'nuci.rpc';
import { list } from 'nuci.app.olsr_services';

return {
	'nuci.olsr-services': methods({
		list: {
			args: {},
			call: () => list({ uci: cursor() })
		}
	})
};
