// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { actions, configText, containerName, imagePart, server, threshold } from './model';

it('only offers actions valid for the native state', () => {
	expect(actions('FROZEN')).toEqual(['unfreeze', 'stop']);
	expect(actions('STOPPING')).toEqual([]);
	expect(actions('STOPPED')).toEqual(['start']);
	expect(actions('RUNNING')).toEqual(['stop', 'reboot', 'freeze']);
});

it('keeps names within native bounds', () => {
	const name = containerName(['web']);
	expect(name('web')).toBe('lxc.name_taken');
	expect(name('web-2.lan')).toBeNull();
	expect(name('')).toBeNull();
	for (const bad of ['../wrong', '-n', 'a b', 'a\nb', 'x'.repeat(64)]) {
		expect(name(bad)).toBe('lxc.bad_name');
		expect(imagePart(bad)).toBe('lxc.bad_name');
	}
});

it('keeps router settings within native bounds', () => {
	expect(server('repo.example.org/lxc')).toBeNull();
	expect(server('localhost:8443/images')).toBeNull();
	for (const bad of ['', 'https://repo.example.org', 'repo.example/../images', 'a\n--force'])
		expect(server(bad)).toBe('lxc.bad_server');
	expect(threshold('50000')).toBeNull();
	for (const bad of ['', '49999', '2147483648', '1e6', '100000\n'])
		expect(threshold(bad)).toBe('lxc.bad_threshold');
});

it('limits a container configuration to what the router takes', () => {
	expect(configText('lxc.net.0.type = empty\n')).toBeNull();
	expect(configText(' \n')).toBe('validate.required');
	expect(configText('ü'.repeat(4097))).toBe('lxc.config_too_long');
});
