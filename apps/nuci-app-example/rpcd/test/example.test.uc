// SPDX-License-Identifier: Apache-2.0
'use strict';

import { test, eq, done } from 'harness';
import { uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { devices, echo } from 'nuci.app.example';

function device(options) {
	return devices({ uci: uci_stub({ nuci_example: { cfg1: { '.type': 'device', ...options } } }) }).devices[0];
}

test('devices: names what it returns and nothing else', () => {
	eq(device({ name: 'Laptop', kind: 'computer', address: '192.168.1.20', quota: '2048', password: 'secret' }), {
		id: 'cfg1', name: 'Laptop', kind: 'computer', address: '192.168.1.20', quota: 2048
	});
	eq(device({}), { id: 'cfg1', name: '', kind: 'other', address: '', quota: null });
	eq(devices({}), { devices: [] });
});

test('devices: a quota is a whole number', () => {
	eq(device({ quota: '0' }).quota, 0);
	for (let v in [ '-1', '01', '12345678', '5\n', '5\nx', 'x\n5', [ '5' ] ])
		eq(device({ quota: v }).quota, null);
});

test('echo: returns the text as it is, within limits', () => {
	eq(echo('<b>路</b>'), { text: '<b>路</b>', bytes: 10 });
	let long = '';
	while (length(long) <= 160)
		long += 'x';
	for (let v in [ null, {}, 'x\n', 'x\r', long ])
		eq(echo(v), STATUS.INVALID_ARGUMENT);
});

done();
