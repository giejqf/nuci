// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { account, configFile, directory } from './validate';
test('configuration is a YAML file in a dedicated directory', () => {
	for (const p of ['/etc/adguardhome/adguardhome.yaml', '/mnt/data/adguard.yml'])
		expect(configFile(p)).toBeNull();
	for (const p of [
		'/etc/adguardhome.yaml',
		'/adguardhome.yaml',
		'/etc/../var/adguard.yaml',
		'relative.yaml',
		'/etc/adguardhome/config.txt',
		'/etc/adguardhome/config.yaml\n',
	])
		expect(configFile(p)).toBe('adguardhome.invalid_config');
});
test('working paths avoid root, /etc and traversal', () => {
	for (const p of ['/var/lib/adguardhome', '/mnt/data']) expect(directory(p)).toBeNull();
	for (const p of ['', '/', '/etc', '/etc/', '/mnt/../etc', '/var/./data', '/var/data\0'])
		expect(directory(p)).toBe('adguardhome.invalid_path');
});
test('account names are plain system names', () => {
	for (const name of ['adguardhome', '_dns', 'a-b_1']) expect(account(name)).toBeNull();
	for (const name of ['', '1dns', 'Root', 'a b', 'a:b', 'x'.repeat(33), 'dns\n'])
		expect(account(name)).toBe('adguardhome.invalid_account');
});
