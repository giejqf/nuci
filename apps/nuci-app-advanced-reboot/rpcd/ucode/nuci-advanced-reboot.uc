// SPDX-License-Identifier: Apache-2.0
'use strict';
import { methods } from 'nuci.rpc';
import { status, select, poweroff, reboot, inspect } from 'nuci.app.advanced_reboot';
return {
	'nuci.advanced-reboot': methods({
		status: { call: () => status() },
		select: { args: { bank: 0, expected: 0, confirm: false, acknowledge: false }, call: a => select(null, a.bank, a.expected, a.confirm, a.acknowledge) },
		inspect: { args: { bank: 0 }, call: a => inspect(null, a.bank) },
		reboot: { args: { confirm: false }, call: a => reboot(null, a.confirm) },
		poweroff: { args: { confirm: false }, call: a => poweroff(null, a.confirm) }
	})
};
