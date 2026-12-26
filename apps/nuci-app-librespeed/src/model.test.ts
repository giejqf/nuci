// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	comparison,
	filePath,
	filterHistory,
	hours,
	joinDays,
	parseDays,
	safeShare,
	serverId,
	serverList,
	statistics,
} from './model';

const accepts = (check: (v: string) => string | null, ...values: string[]) => {
	for (const v of values) expect(check(v), v).toBeNull();
};
const rejects = (check: (v: string) => string | null, ...values: string[]) => {
	for (const v of values) expect(check(v), v).not.toBeNull();
};

it('accepts the hours the init script keeps, and nothing it would replace', () => {
	accepts(hours, '', '0', '23', '2-5', '02-05', '7-7');
	rejects(hours, '24', '22-3', '-5', '5-', '1-2-3', '1,2', '* *', '2 - 5');
});

it('reads day lists and ranges and writes what cron understands', () => {
	expect(parseDays('*')).toHaveLength(7);
	expect(parseDays('')).toEqual([]);
	expect(parseDays('0,2-4')).toEqual(['2', '3', '4', '0']);
	expect(parseDays('7,5-2,x')).toEqual([]);
	expect(joinDays(['2', '3', '4', '0'])).toBe('0,2,3,4');
	expect(joinDays(parseDays('*'))).toBe('*');
	expect(joinDays([])).toBeNull();
});

it('rejects unsafe server lists and paths and keeps private endpoints', () => {
	accepts(serverList, '', 'http://127.0.0.1/servers.json', 'https://[2001:db8::1]:8443/list');
	rejects(serverList, 'javascript:alert(1)', 'http://u:p@host/', 'https://host/\nx');
	rejects(serverList, 'file:///etc/passwd', 'https://host/a b', 'https://' + 'a'.repeat(2050));
	accepts(filePath, '', '/etc/librespeed/daily.jsonl');
	rejects(filePath, '/etc/../shadow', '/etc/', 'daily.jsonl', '/a//b', '/a\nb', '/');
	accepts(serverId, '', 'auto', '42');
	rejects(serverId, 'not-an-id', '-1', '1 2');
});

it('share links allow only plain HTTP(S) destinations without credentials', () => {
	expect(safeShare('https://example.org/result/1')).toBe('https://example.org/result/1');
	for (const v of ['javascript:alert(1)', 'data:text/html,x', 'https://user:password@host/'])
		expect(safeShare(v)).toBeUndefined();
});

it('statistics ignore missing values, keep real zeros and use the extremes of archived days', () => {
	expect(
		statistics(
			[{ download_mbps: 0 }, { download_mbps: 20 }, { download_mbps: NaN }, {}],
			'download_mbps',
		),
	).toEqual({ min: 0, avg: 10, max: 20 });
	expect(statistics([], 'ping_ms')).toBeNull();
	expect(
		statistics(
			[
				{ ping_ms: 10, ping_ms_min: 2, ping_ms_max: 20 },
				{ ping_ms: 20, ping_ms_min: 5, ping_ms_max: 50 },
			],
			'ping_ms',
		),
	).toEqual({ min: 2, avg: 15, max: 50 });
});

it('compares only periods of the same resolution and never divides by zero', () => {
	const now = [{ upload_mbps: 20 }];
	expect(comparison(now, [{ upload_mbps: 10 }], 'upload_mbps', true)).toBe(1);
	expect(comparison(now, [{ upload_mbps: 10 }], 'upload_mbps', false)).toBeNull();
	expect(comparison(now, [{ upload_mbps: 0 }], 'upload_mbps', true)).toBeNull();
});

it('filters by server and interface together, oldest first', () => {
	const a = { epoch: 2, server: { name: 'Local' }, interface: 'lan' };
	const b = { epoch: 1, server: { name: 'Local' }, interface: 'wan' };
	const c = { epoch: 3, server: { name: 'Other' }, interface: 'lan' };
	expect(filterHistory([a, c, b], 'Local', 'lan')).toEqual([a]);
	expect(filterHistory([a, c, b], 'Local', '')).toEqual([b, a]);
});
