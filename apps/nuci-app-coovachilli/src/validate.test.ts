// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import en from './en.json';
import { fields, groups, instanceName, invalid, managedHook, rule, sectionError } from './validate';

test('native fields and comma-separated values', () => {
	expect(fields).toHaveLength(104);
	expect(managedHook('ipup', '/etc/chilli/up.sh')).toBe('/usr/libexec/nuci/coovachilli-up');
	expect(managedHook('ipdown', '/custom/down.sh')).toBe('/custom/down.sh');
	for (const [k, v] of [
		['cidr', '10.179.41.0/24'],
		['csv', '.example.com,10.2.0.0/16'],
		['macs', '02:00:00:CC:41:02,02-00-00-CC-41-03'],
		['url', 'https://login.example.com/portal'],
		['secret', "s'ecure"],
		['ipv6mode', '6and4'],
		['port', '0'],
		['host', 'radius.example.com'],
	])
		expect(rule(k!)(v!), `${k} ${v}`).toBeNull();
	expect(instanceName('nuci_guest')).toBeNull();
	for (const v of ['', '1guest', 'a b', 'a'.repeat(33)]) expect(instanceName(v)).not.toBeNull();
});

test('configuration injection is refused', () => {
	for (const [k, v] of [
		['ip', '::1'],
		['cidr', '10.0.0.0/33'],
		['cidr', '10.0.0.0'],
		['secret', 'x"\nuamanyip'],
		['text', 'a\\b'],
		['path', '/etc/../shadow'],
		['device', 'lan;reboot'],
		['device', 'guest0\nuamanyip'],
		['macs', '02:00:00:CC:41:02;x'],
		['url', 'javascript:alert(1)'],
		['port', '65536'],
	])
		expect(rule(k!)(v!), `${k} ${v}`).not.toBeNull();
});

test('an enabled instance needs a TUN device and one guest device or network', () => {
	const ok = { disabled: '0', tundev: 'tun0', dhcpif: 'guest0' };
	expect(invalid(ok)).toBeNull();
	expect(invalid({ disabled: '1' })).toBeNull();
	expect(invalid({ disabled: 'true' })).toBeNull();
	expect(invalid({ disabled: '0' })).toBe('tundev');
	expect(invalid({ tundev: 'tun0' })).toBe('dhcpif');
	expect(sectionError('network', { ...ok, network: 'lan' })).toBe(
		'coovachilli.device_or_network',
	);
	expect(invalid({ ...ok, dhcpstart: '20', dhcpend: '10' })).toBe('dhcpstart');
	expect(invalid({ ...ok, uamport: 'x' })).toBe('uamport');
});

test('every field and group has a label', () => {
	for (const f of fields)
		if (f.key !== 'disabled') expect(en).toHaveProperty([`coovachilli.field_${f.key}`]);
	for (const g of groups) expect(en).toHaveProperty([`coovachilli.group_${g}`]);
});
