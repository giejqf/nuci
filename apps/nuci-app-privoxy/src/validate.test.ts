// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	aclRuleOk,
	dirPathOk,
	emailOk,
	filenameOk,
	forwardRuleOk,
	listenAddrOk,
	uintRangeOk,
} from './validate';

describe('privoxy validators', () => {
	it('validates paths, listen addresses and ACL rules', () => {
		expect(dirPathOk('/etc/privoxy', false)).toBe(true);
		expect(dirPathOk('/etc/../shadow', false)).toBe(false);
		expect(filenameOk('privoxy.log')).toBe(true);
		expect(filenameOk('../shadow')).toBe(false);
		expect(listenAddrOk('127.0.0.1:8118')).toBe(true);
		expect(listenAddrOk('[::1]:8118')).toBe(true);
		expect(listenAddrOk('127.0.0.1:0')).toBe(false);
		expect(aclRuleOk('192.168.1.0/24')).toBe(true);
		expect(aclRuleOk('192.168.1.0/24 10.0.0.0/8')).toBe(true);
		expect(aclRuleOk('bad rule; id')).toBe(false);
	});

	it('validates numeric bounds, email and forwarding rules', () => {
		expect(uintRangeOk('4096', 1, 4096)).toBe(true);
		expect(uintRangeOk('5000', 1, 4096)).toBe(false);
		expect(emailOk('admin@example.org')).toBe(true);
		expect(emailOk('invalid')).toBe(false);
		expect(forwardRuleOk('/ 127.0.0.1:9050 .')).toBe(true);
		expect(forwardRuleOk('onlyone')).toBe(false);
	});
});
