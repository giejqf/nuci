// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fields, validate } from './validate';
const field = (key: string) => fields.find((f) => f.key === key)!;
test('native options validate IPs, binary keys, SSIDs, MAC lists and signed metrics', () => {
	for (const [k, v] of [
		['tcp_ip', '127.0.0.1'],
		['shared_key', '1234567890123456'],
		['rrm_mode', 'pAt'],
		['neighbors', '02:11:22:33:44:55 02:11:22:33:44:66'],
		['steering_ssid', 'Guest Wi-Fi'],
		['rssi_val', '-60'],
	])
		expect(validate(field(k!), v!)).toBeNull();
	for (const [k, v] of [
		['tcp_ip', '::1'],
		['tcp_port', '65536'],
		['rrm_mode', 'pp'],
		['update_client', '0'],
		['shared_key', 'short'],
		['hostapd_dir', '/var/run/../shadow'],
		['steering_ssid', '字'.repeat(11)],
		['rssi_val', '-121'],
	])
		expect(validate(field(k!), v!)).not.toBeNull();
});
test('server and browser field definitions remain identical', () => {
	const source = readFileSync(
		new URL('../rpcd/lib/nuci/app/dawn-fields.uc', import.meta.url),
		'utf8',
	);
	expect(JSON.parse(source.match(/let fields = (.+);/)![1]!)).toEqual(fields);
});
