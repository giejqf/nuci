// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import {
	fields,
	fieldId,
	validate,
	statistics,
	comparison,
	filterHistory,
	safeShare,
} from './model';
const defaults = () => Object.fromEntries(fields.map((f) => [fieldId(f), f.fallback]));
it('accepts native defaults and all thirteen settings without dropping disabled options', () => {
	expect(fields).toHaveLength(13);
	expect(validate(defaults())).toBeNull();
	expect(validate({ ...defaults(), schedule_enabled: '0', schedule_hours: '22-3' })).toBe(
		'schedule_hours',
	);
});
it('validates native schedule bounds, ascending day/hour ranges and extended native intervals', () => {
	for (const interval of ['15m', '30m', '1h', '6h', '12h', '1d', '24h', '2h'])
		expect(
			validate({
				...defaults(),
				schedule_interval: interval,
				schedule_days: '0,2-4',
				schedule_hours: '02-05',
			}),
		).toBeNull();
	for (const interval of ['0m', '60m', '25h', '2d', '1h;reboot'])
		expect(validate({ ...defaults(), schedule_interval: interval })).toBe('schedule_interval');
	for (const days of ['7', '5-2', '* * *', '1,,2'])
		expect(validate({ ...defaults(), schedule_days: days })).toBe('schedule_days');
});
it('rejects unsafe server URLs and malformed paths and retains supported private endpoints', () => {
	for (const url of [
		'javascript:alert(1)',
		'http://u:p@host/',
		'https://host/\nx',
		'file:///etc/passwd',
	])
		expect(validate({ ...defaults(), main_server_list: url })).toBe('main_server_list');
	expect(
		validate({
			...defaults(),
			main_server_list: 'http://127.0.0.1/servers.json',
			history_archive_path: '/etc/librespeed/daily.jsonl',
		}),
	).toBeNull();
	expect(validate({ ...defaults(), history_path: '/etc/../shadow' })).toBe('history_path');
	expect(validate({ ...defaults(), main_server: 'not-an-id' })).toBe('main_server');
});
it('share links allow only plain HTTP(S) destinations without credentials', () => {
	expect(safeShare('https://example.org/result/1')).toBe('https://example.org/result/1');
	for (const v of ['javascript:alert(1)', 'data:text/html,x', 'https://user:password@host/'])
		expect(safeShare(v)).toBeUndefined();
});
it('raw statistics ignore unavailable measurements and preserve real zero values', () => {
	expect(
		statistics(
			[{ download_mbps: 0 }, { download_mbps: 20 }, { download_mbps: NaN }, {}],
			'download_mbps',
		),
	).toEqual({ min: 0, avg: 10, max: 20, latest: 20 });
	expect(statistics([], 'ping_ms')).toBeNull();
});
it('daily summaries use archived min/max with the mean of completed days', () => {
	expect(
		statistics(
			[
				{ ping_ms: 10, ping_ms_min: 2, ping_ms_max: 20 },
				{ ping_ms: 20, ping_ms_min: 5, ping_ms_max: 50 },
			],
			'ping_ms',
		),
	).toEqual({ min: 2, avg: 15, max: 50, latest: 20 });
});
it('period changes compare matching resolutions and never divide by zero', () => {
	expect(
		comparison([{ upload_mbps: 20 }], [{ upload_mbps: 10 }], 'upload_mbps', 'raw', 'raw'),
	).toBe(100);
	expect(
		comparison([{ upload_mbps: 20 }], [{ upload_mbps: 10 }], 'upload_mbps', '1d', 'raw'),
	).toBeNull();
	expect(
		comparison([{ upload_mbps: 20 }], [{ upload_mbps: 0 }], 'upload_mbps', 'raw', 'raw'),
	).toBeNull();
});
it('server/interface filters are conjunctive and chart order follows measurement time', () => {
	const a = { epoch: 2, server: { name: 'Local' }, interface: 'lan' },
		b = { epoch: 1, server: { name: 'Local' }, interface: 'wan' },
		c = { epoch: 3, server: { name: 'Other' }, interface: 'lan' };
	expect(filterHistory([a, c, b], 'Local', 'lan')).toEqual([a]);
	expect(filterHistory([a, c, b], 'Local', '')).toEqual([b, a]);
});
