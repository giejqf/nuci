// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { absolutePath, listenAddress, parseLog, webUiUrl } from './v2raya';

describe('v2raya helpers', () => {
	it('accepts the listen addresses v2rayA starts with', () => {
		for (const v of ['', '0.0.0.0:2017', ':2019', '[::1]:2020', '[::]:2018', 'router.lan:80'])
			expect(listenAddress(v), v).toBeNull();
		for (const v of ['bad', '127.0.0.1', '0.0.0.0:0', '0.0.0.0:65536', '::1:2017', 'a b:1'])
			expect(listenAddress(v), v).not.toBeNull();
		expect(absolutePath('/usr/bin/xray')).toBeNull();
		expect(absolutePath('xray')).not.toBeNull();
	});

	it('links to an address the browser can reach', () => {
		expect(webUiUrl('192.168.1.1', '0.0.0.0:2018')).toBe('http://192.168.1.1:2018/');
		expect(webUiUrl('192.168.1.1', '')).toBe('http://192.168.1.1:2017/');
		expect(webUiUrl('fd00::1', '[::]:2017')).toBe('http://[fd00::1]:2017/');
		expect(webUiUrl('[fd00::1]', ':2017')).toBe('http://[fd00::1]:2017/');
		expect(webUiUrl('router.lan', '10.0.0.1:2018')).toBe('http://10.0.0.1:2018/');
		for (const v of ['127.0.0.1:2017', 'localhost:2017', '[::1]:2017', 'nonsense'])
			expect(webUiUrl('192.168.1.1', v), v).toBeNull();
	});

	it('reads log lines with their level and source', () => {
		const lines = parseLog(
			'2026/12/25 04:21:03.601  [A] [main.go:29]  Starting...\n' +
				'2026/12/25 04:21:04.000  [E] [main.go:30]  run: listen tcp\n\n' +
				'a second line of that error',
		);
		expect(lines).toEqual([
			{
				key: 0,
				time: '2026-12-25 04:21:03',
				level: 5,
				source: 'main.go:29',
				msg: 'Starting...',
			},
			{
				key: 1,
				time: '2026-12-25 04:21:04',
				level: 3,
				source: 'main.go:30',
				msg: 'run: listen tcp',
			},
			{ key: 3, time: '', level: 3, msg: 'a second line of that error' },
		]);
	});
});
