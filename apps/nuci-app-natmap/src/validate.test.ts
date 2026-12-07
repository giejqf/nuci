// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	fwmarkOk,
	pathOk,
	portOrRangeOk,
	serverOk,
	validateRule,
	type RuleDraft,
} from './validate';

const baseRule: RuleDraft = {
	enable: true,
	udp_mode: '1',
	family: 'ipv4',
	interface: 'wan',
	interval: '10',
	stun_cycle: '5',
	stun_server: '127.0.0.1:3478',
	http_server: '',
	fwmark: '0x1',
	port: '18080',
	port_random: false,
	forward_mode: false,
	forward_target: '',
	forward_port: '',
	forward_timeout: '',
	forward_congestion: '',
	notify_script: '',
	log_stdout: true,
	log_stderr: true,
};

describe('natmap validation', () => {
	it('validates servers, port ranges, fwmarks and script paths', () => {
		expect(serverOk('stunserver.stunprotocol.org')).toBe(true);
		expect(serverOk('127.0.0.1:3478')).toBe(true);
		expect(serverOk('[::1]:3478')).toBe(true);
		expect(serverOk('bad host:3478')).toBe(false);
		expect(portOrRangeOk('0')).toBe(true);
		expect(portOrRangeOk('8080')).toBe(true);
		expect(portOrRangeOk('10000-10020')).toBe(true);
		expect(portOrRangeOk('10020-10000')).toBe(false);
		expect(portOrRangeOk('70000')).toBe(false);
		expect(fwmarkOk('0x1f')).toBe(true);
		expect(fwmarkOk('42')).toBe(true);
		expect(fwmarkOk('077')).toBe(true);
		expect(fwmarkOk('0x100000000')).toBe(false);
		expect(pathOk('/usr/local/bin/notify.sh')).toBe(true);
		expect(pathOk('/etc/../shadow')).toBe(false);
	});

	it('validates TCP/UDP rules and forward mode requirements', () => {
		expect(validateRule(baseRule)).toBeNull();
		expect(validateRule({ ...baseRule, udp_mode: '0', http_server: '' })).toBe('http_server');
		expect(validateRule({ ...baseRule, udp_mode: '0', http_server: 'example.com' })).toBeNull();
		expect(validateRule({ ...baseRule, interval: '0' })).toBe('interval');
		expect(validateRule({ ...baseRule, forward_mode: true, forward_target: '' })).toBe(
			'forward_target',
		);
		expect(
			validateRule({
				...baseRule,
				forward_mode: true,
				forward_target: '192.168.1.10',
				forward_port: '8080',
				forward_timeout: '60',
			}),
		).toBeNull();
	});
});
