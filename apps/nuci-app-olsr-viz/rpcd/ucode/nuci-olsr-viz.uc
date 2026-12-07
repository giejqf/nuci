// SPDX-License-Identifier: Apache-2.0
'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { methods } from 'nuci.rpc';
import { graph } from 'nuci.app.olsr_viz';

const bus = connect();

return {
	'nuci.olsr-viz': methods({
		graph: {
			args: {},
			call: () => graph({ uci: cursor(), ubus: bus })
		}
	})
};
