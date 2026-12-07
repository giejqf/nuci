// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { list, parse_module } from 'nuci.app.sfp_info';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-sfp-' + name + '-XXXXXX');
	mkdir(dir + '/sys', 0o755);
	mkdir(dir + '/sys/class', 0o755);
	mkdir(dir + '/sys/class/net', 0o755);
	mkdir(dir + '/sys/class/net/lo', 0o755);
	mkdir(dir + '/sys/class/net/eth0', 0o755);
	mkdir(dir + '/sys/class/net/eth0/device', 0o755);
	mkdir(dir + '/sys/class/net/sfp0', 0o755);
	mkdir(dir + '/sys/class/net/sfp0/device', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/usr/sbin/ethtool', 'bin');
	let err = null;
	try {
		fn(dir);
	} catch (e) {
		err = e;
	}
	system([ 'rm', '-rf', dir ]);
	if (err)
		die(err);
}

test('parse_module: handles single-channel SFP and multi-channel QSFP telemetry', () => {
	let sfp = parse_module([ {
		identifier_description: 'SFP',
		connector_description: 'LC',
		laser_wavelength: 1310,
		vendor_name: 'FS',
		vendor_oui: [ 0x00, 0x1b, 0x21 ],
		vendor_pn: 'SFP-10G-LR',
		vendor_sn: 'SN123',
		date_code: '250115',
		transceiver_type: [ '10G Base-LR' ],
		module_temperature_measurement: 41.5,
		module_voltage_measurement: 3.31,
		laser_tx_bias_current: 28.4,
		transmit_avg_optical_power: 0.5,
		rx_power: { value: 0.25, type: 'average power' },
		module_temperature_high_warning: true,
		module_temperature: { high_alarm_threshold: 75, low_alarm_threshold: -5 }
	} ], 'sfp0');
	eq(sfp.vendor_oui, '00:1b:21');
	eq(sfp.diagnostics.temperature_c, 41.5);
	eq(sfp.warnings.temp_high, true);
	eq(sfp.thresholds.temp_high_c, 75);
	eq(sfp.channels, []);

	let qsfp = parse_module([ {
		identifier_description: 'QSFP28',
		laser_tx_bias_current: [ 30.0, 31.0 ],
		transmit_avg_optical_power: [ 1.0, 1.0 ],
		rx_power: { values: [ 0.5, 0.25 ] },
		laser_rx_power_low_alarm: [ false, true ]
	} ], 'qsfp0');
	eq(length(qsfp.channels), 2);
	eq(qsfp.alarms.rx_power_low, true);
	eq(qsfp.diagnostics.bias_current_ma, 30.0);
});

test('list: scans only physical NICs and ignores non-SFP interfaces', () => {
	with_root('list', (root) => {
		let res = list({
			root,
			run: (argv) => {
				if (argv[3] == 'sfp0')
					return '[{"identifier_description":"SFP","vendor_name":"OEM","vendor_pn":"LR-10G"}]';
				return '';
			}
		});
		eq(res.installed, true);
		eq(length(res.interfaces_scanned), 2);
		eq(length(res.modules), 1);
		eq(res.modules[0].iface, 'sfp0');
		eq(res.modules[0].vendor_pn, 'LR-10G');
	});
});

done();
