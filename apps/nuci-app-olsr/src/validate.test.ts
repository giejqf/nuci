// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import {
	decimal,
	etxKind,
	formatEtx,
	meshName,
	netmask,
	networkOf,
	path,
	service,
	speedPair,
	suffix,
} from './validate';

// The component library needs the Svelte compiler; the validators do not.
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));

describe('olsr validators', () => {
	it('asks for the decimal point the olsrd parser needs', () => {
		const pollrate = decimal(0.01, 9.99);
		expect(pollrate('')).toBeNull();
		expect(pollrate('0.05')).toBeNull();
		expect(pollrate('1')).toBe('olsr.err_decimal');
		expect(pollrate('.5')).toBe('olsr.err_decimal');
		expect(pollrate('-1.0')).toBe('olsr.err_decimal');
		expect(pollrate('10.0')).toBe('validate.range');
	});

	it('accepts only networks that olsrd announces', () => {
		expect(netmask('255.255.255.0')).toBeNull();
		expect(netmask('0.0.0.0')).toBeNull();
		expect(netmask('255.255.255.255')).toBeNull();
		expect(netmask('255.0.255.0')).toBe('olsr.err_netmask');
		expect(netmask('24')).toBe('olsr.err_netmask');
		expect(networkOf('255.255.255.0')('10.22.0.0')).toBeNull();
		expect(networkOf('255.255.255.0')('10.1.2.3')).toBe('olsr.err_host_bits');
		expect(networkOf('0.0.0.0')('0.0.0.0')).toBeNull();
		expect(networkOf('255.255.255.255')('10.1.2.3')).toBeNull();
		expect(networkOf('')('10.1.2.3')).toBeNull();
		expect(networkOf('255.0.0.0')('300.0.0.0')).toBe('validate.ipv4');
	});

	it('checks speeds, paths and names', () => {
		expect(speedPair('128 1024')).toBeNull();
		expect(speedPair('128')).toBe('olsr.err_speed');
		expect(path('/etc/olsrd.conf')).toBeNull();
		expect(path('/etc/../shadow')).toBe('olsr.err_path');
		expect(path('/etc/my file')).toBe('olsr.err_path');
		expect(meshName('roof-node.north')).toBeNull();
		expect(meshName('roof node')).toBe('olsr.err_name');
		expect(suffix('.mesh')).toBeNull();
		expect(service('http://10.22.0.1:80/|tcp|Wiki of the mesh')).toBeNull();
		expect(service('http://10.22.0.1/|tcp|Wiki')).toBe('olsr.err_service');
		expect(service('http://10.22.0.1:80/')).toBe('olsr.err_service');
		expect(suffix('mesh')).toBe('olsr.err_suffix');
	});

	it('shows the ETX that jsoninfo reports', () => {
		expect(formatEtx(1)).toBe('1.00');
		expect(formatEtx(6.396484)).toBe('6.40');
		expect(formatEtx(4194304)).toBe('∞');
		expect(formatEtx(null)).toBe('∞');
		expect(etxKind(1)).toBe('success');
		expect(etxKind(2.5)).toBe('warning');
		expect(etxKind(6.4)).toBe('error');
		expect(etxKind(4194304)).toBe('error');
	});
});
