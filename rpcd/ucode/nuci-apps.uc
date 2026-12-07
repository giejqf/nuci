// SPDX-License-Identifier: Apache-2.0
//
// nuci.apps — installed nuci-app manifests for the SPA router.

'use strict';

import { methods } from 'nuci.rpc';
import { list_apps } from 'nuci.apps';
import { protect_source_fds, schedule_source_protection } from 'nuci.runtime';
import { timer } from 'uloop';

// Bound compiler sources across rpcd's session-preserving SIGHUP self-exec.
schedule_source_protection(timer);

return {
	'nuci.apps': methods({
		list: {
			args: {},
			call: () => { protect_source_fds(); return { apps: list_apps() }; }
		}
	})
};
