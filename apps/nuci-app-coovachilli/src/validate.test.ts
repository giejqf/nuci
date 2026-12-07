// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fields, invalid, validate, managedHook } from './validate';
test('native fields and comma-separated values', () => {
	expect(fields).toHaveLength(104);
	expect(managedHook('ipup', '/etc/chilli/up.sh')).toBe('/usr/libexec/nuci/coovachilli-up');
	expect(managedHook('ipdown', '/custom/down.sh')).toBe('/custom/down.sh');
	expect(fields.some((f) => f.key === 'adminpasswd')).toBe(true);
	for (const [k, v] of [
		['cidr', '10.179.41.0/24'],
		['csv', '.example.com,10.2.0.0/16'],
		['macs', '02:00:00:CC:41:02,02-00-00-CC-41-03'],
		['url', 'https://login.example.com/portal'],
		['secret', "s'ecure"],
		['ipv6mode', '6and4'],
	])
		expect(validate(k!, v!)).toBe(true);
});
test('reject configuration injection and unsafe instance combinations', () => {
	for (const [k, v] of [
		['ip', '::1'],
		['cidr', '10.0.0.0/33'],
		['secret', 'x"\nuamanyip'],
		['path', '/etc/../shadow'],
		['device', 'lan;reboot'],
	])
		expect(validate(k!, v!)).toBe(false);
	expect(invalid({ disabled: '0', tundev: 'tun0', dhcpif: 'guest0', network: 'lan' })).toBe(
		'network',
	);
	expect(invalid({ disabled: '1' })).toBeNull();
});
