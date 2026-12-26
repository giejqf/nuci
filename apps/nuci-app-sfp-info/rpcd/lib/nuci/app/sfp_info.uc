// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lsdir, stat } from 'fs';
import { log } from 'math';
import { context } from 'nuci.util';

const ETHTOOL = '/usr/sbin/ethtool';
const IFACE_RE = /^[A-Za-z0-9._:-]+$/s;

const ALARM_KEYS = {
	laser_bias_current_high_alarm: 'tx_bias_high',
	laser_output_power_high_alarm: 'tx_power_high',
	laser_tx_power_high_alarm: 'tx_power_high',
	laser_bias_current_low_alarm: 'tx_bias_low',
	laser_output_power_low_alarm: 'tx_power_low',
	laser_tx_power_low_alarm: 'tx_power_low',
	module_temperature_high_alarm: 'temp_high',
	module_temperature_low_alarm: 'temp_low',
	module_voltage_high_alarm: 'voltage_high',
	module_voltage_low_alarm: 'voltage_low',
	laser_rx_power_high_alarm: 'rx_power_high',
	laser_rx_power_low_alarm: 'rx_power_low'
};

const WARNING_KEYS = {
	laser_bias_current_high_warning: 'tx_bias_high',
	laser_output_power_high_warning: 'tx_power_high',
	laser_tx_power_high_warning: 'tx_power_high',
	laser_bias_current_low_warning: 'tx_bias_low',
	laser_output_power_low_warning: 'tx_power_low',
	laser_tx_power_low_warning: 'tx_power_low',
	module_temperature_high_warning: 'temp_high',
	module_temperature_low_warning: 'temp_low',
	module_voltage_high_warning: 'voltage_high',
	module_voltage_low_warning: 'voltage_low',
	laser_rx_power_high_warning: 'rx_power_high',
	laser_rx_power_low_warning: 'rx_power_low'
};

const THRESHOLD_KEYS = {
	module_temperature: { hi: 'temp_high_c', lo: 'temp_low_c' },
	module_voltage: { hi: 'voltage_high_v', lo: 'voltage_low_v' },
	laser_bias_current: { hi: 'tx_bias_high_ma', lo: 'tx_bias_low_ma' },
	laser_output_power: { hi: 'tx_power_high_mw', lo: 'tx_power_low_mw' },
	laser_rx_power: { hi: 'rx_power_high_mw', lo: 'rx_power_low_mw' }
};

function mw_to_dbm(mw) {
	if (mw == null || +mw <= 0)
		return null;
	return 10 * log(+mw) / log(10);
}

function collect_flags(src, mapping) {
	let out = {};
	for (let raw_key, short_key in mapping) {
		let val = src[raw_key];
		if (val == null)
			continue;
		if (type(val) == 'array') {
			let any_set = false;
			for (let item in val) {
				if (item) {
					any_set = true;
					break;
				}
			}
			out[short_key] = any_set;
		} else {
			out[short_key] = !!val;
		}
	}
	return out;
}

function parse_module(raw_json, iface) {
	let rec = type(raw_json) == 'array' ? raw_json[0] : raw_json;
	if (type(rec) != 'object')
		return null;
	let identifier = rec.identifier_description || null;
	if (!identifier)
		return null;

	let oui = null;
	if (type(rec.vendor_oui) == 'array' && length(rec.vendor_oui) >= 3)
		oui = sprintf('%02x:%02x:%02x', +rec.vendor_oui[0], +rec.vendor_oui[1], +rec.vendor_oui[2]);

	let types = [];
	if (type(rec.transceiver_type) == 'array') {
		for (let item in rec.transceiver_type)
			if (type(item) == 'string' && length(item) > 0)
				push(types, item);
	} else if (type(rec.transceiver_type) == 'string' && length(rec.transceiver_type) > 0) {
		push(types, rec.transceiver_type);
	}

	let bias = rec.laser_tx_bias_current;
	let tx = rec.transmit_avg_optical_power;
	let rx_obj = rec.rx_power;
	let rx_arr = type(rx_obj) == 'object' && type(rx_obj.values) == 'array' ? rx_obj.values : null;
	let multi = type(bias) == 'array' || type(tx) == 'array' || rx_arr != null;

	let channels = [];
	if (multi) {
		let count = 1;
		if (type(bias) == 'array' && length(bias) > count) count = length(bias);
		if (type(tx) == 'array' && length(tx) > count) count = length(tx);
		if (rx_arr != null && length(rx_arr) > count) count = length(rx_arr);
		if (count > 8) count = 8;
		for (let i = 0; i < count; i++) {
			let b = type(bias) == 'array' && bias[i] != null ? +bias[i] : null;
			let t_mw = type(tx) == 'array' && tx[i] != null ? +tx[i] : null;
			let r_mw = rx_arr != null && rx_arr[i] != null ? +rx_arr[i] : null;
			push(channels, {
				channel: i + 1,
				bias_current_ma: b,
				tx_power_mw: t_mw,
				tx_power_dbm: mw_to_dbm(t_mw),
				rx_power_mw: r_mw,
				rx_power_dbm: mw_to_dbm(r_mw)
			});
		}
	}

	let primary_bias = multi ? channels[0]?.bias_current_ma ?? null : (bias != null ? +bias : null);
	let primary_tx_mw = multi ? channels[0]?.tx_power_mw ?? null : (tx != null ? +tx : null);
	let primary_rx_mw = multi
		? channels[0]?.rx_power_mw ?? null
		: (type(rx_obj) == 'object' && rx_obj.value != null ? +rx_obj.value : null);

	let thresholds = {};
	for (let src_key, pair in THRESHOLD_KEYS) {
		let obj = rec[src_key];
		if (type(obj) == 'object') {
			thresholds[pair.hi] = obj.high_alarm_threshold != null ? +obj.high_alarm_threshold : null;
			thresholds[pair.lo] = obj.low_alarm_threshold != null ? +obj.low_alarm_threshold : null;
		}
	}

	return {
		iface,
		present: true,
		identifier,
		connector: rec.connector_description || null,
		wavelength: rec.laser_wavelength != null ? +rec.laser_wavelength : null,
		vendor_name: rec.vendor_name || null,
		vendor_oui: oui,
		vendor_pn: rec.vendor_pn || null,
		vendor_rev: rec.vendor_rev || null,
		vendor_sn: rec.vendor_sn || null,
		date_code: rec.date_code || null,
		transceiver_type: types,
		diagnostics: {
			temperature_c: rec.module_temperature_measurement != null ? +rec.module_temperature_measurement : null,
			voltage_v: rec.module_voltage_measurement != null ? +rec.module_voltage_measurement : null,
			bias_current_ma: primary_bias,
			tx_power_mw: primary_tx_mw,
			tx_power_dbm: mw_to_dbm(primary_tx_mw),
			rx_power_mw: primary_rx_mw,
			rx_power_dbm: mw_to_dbm(primary_rx_mw)
		},
		channels,
		alarms: collect_flags(rec, ALARM_KEYS),
		warnings: collect_flags(rec, WARNING_KEYS),
		thresholds
	};
}

function list(ctx) {
	let c = context(ctx);
	let installed = !!stat(`${c.root}${ETHTOOL}`);
	let modules = [];
	let scanned = [];
	let names = lsdir(`${c.root}/sys/class/net`) ?? [];
	for (let name in names) {
		if (!match(name, IFACE_RE))
			continue;
		if (!stat(`${c.root}/sys/class/net/${name}/device`))
			continue;
		push(scanned, name);
		if (!installed)
			continue;
		let raw = c.run([ ETHTOOL, '--json', '-m', name ]);
		if (type(raw) != 'string' || length(trim(raw)) == 0)
			continue;
		try {
			let parsed = parse_module(json(trim(raw)), name);
			if (parsed)
				push(modules, parsed);
		} catch (e) {
			// Ignore non-SFP interfaces or unsupported EEPROM output.
		}
	}
	return {
		installed,
		interfaces_scanned: scanned,
		modules
	};
}

export { list, parse_module };
