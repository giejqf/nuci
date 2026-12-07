// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { parseClientOptions, resolveTerminalUrl } from './ttyd';

describe('ttyd helpers', () => {
	it('builds safe terminal URLs and rejects javascript: overrides or random port 0', () => {
		expect(resolveTerminalUrl('192.168.1.1', '7681', false, '')).toEqual({
			url: 'http://192.168.1.1:7681',
		});
		expect(resolveTerminalUrl('router.local', '7682', true, '')).toEqual({
			url: 'https://router.local:7682',
		});
		expect(resolveTerminalUrl('router.local', '0', false, '')).toEqual({
			url: null,
			reason: 'random_port',
		});
		expect(
			resolveTerminalUrl('router.local', '7681', false, 'https://term.example.com'),
		).toEqual({
			url: 'https://term.example.com',
		});
		expect(resolveTerminalUrl('router.local', '7681', false, 'javascript:alert(1)')).toEqual({
			url: null,
			reason: 'invalid_url',
		});
	});

	it('parses client_option lists', () => {
		expect(parseClientOptions('fontSize=14, theme=dark')).toEqual([
			'fontSize=14',
			'theme=dark',
		]);
	});
});
