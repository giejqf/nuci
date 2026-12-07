// SPDX-License-Identifier: Apache-2.0
'use strict';

import { methods } from 'nuci.rpc';
import { list } from 'nuci.app.sfp_info';

return {
	'nuci.sfp-info': methods({
		list: {
			args: {},
			call: () => list(null)
		}
	})
};
