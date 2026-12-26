// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { CheckSummary } from './api';
import { compareReleases, newerReleases, serverUrl } from './releases';

const check = (from: string, versions: string[]) =>
	({ from: { version: from }, branches: { a: { versions } } }) as unknown as CheckSummary;

describe('asu releases', () => {
	it('orders releases and candidates', () => {
		const sorted = ['25.12.10', '25.12.0', '25.12.0-rc2', '25.12.9', '25.12.0-rc10', '24.10.7'];
		expect(sorted.sort(compareReleases)).toEqual([
			'24.10.7',
			'25.12.0-rc2',
			'25.12.0-rc10',
			'25.12.0',
			'25.12.9',
			'25.12.10',
		]);
	});

	it('offers newer releases only', () => {
		const versions = ['25.12.7', '25.12.8', '26.12.0-rc1', '26.12-SNAPSHOT', '24.10.9'];
		expect(newerReleases(check('25.12.7', versions))).toEqual(['26.12.0-rc1', '25.12.8']);
		expect(newerReleases(check('SNAPSHOT', versions))).toEqual([]);
		expect(newerReleases(null)).toEqual([]);
	});

	it('checks the address of the build service', () => {
		for (const v of ['', 'https://sysupgrade.openwrt.org', 'http://10.0.2.2:9001/asu'])
			expect(serverUrl(v), v).toBeNull();
		for (const v of ['sysupgrade.openwrt.org', 'ftp://x', "https://x/'$(id)", 'http://a b'])
			expect(serverUrl(v), v).toBe('asu.invalid_url');
	});
});
