// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { UciModel, type UciApi } from '../../../packages/uci/src/model';
import type { UciSection, UciValues } from '../../../packages/rpc/src/index';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { prepareBridge } from './prepare';
const section = (
	name: string,
	type: string,
	values: Record<string, string | string[]>,
): UciSection => ({ '.name': name, '.type': type, '.anonymous': false, '.index': 0, ...values });
async function model(data: Record<string, UciValues>) {
	const api: UciApi = {
		getAll: async (c) => structuredClone(data[c] ?? {}),
		changes: async () => ({}),
		set: vi.fn(async () => {}),
		add: vi.fn(async () => ''),
		delete: vi.fn(async () => {}),
		order: vi.fn(async () => {}),
		revert: vi.fn(async () => {}),
		apply: vi.fn(async () => {}),
		confirm: vi.fn(async () => {}),
	};
	const uci = new UciModel(api);
	await uci.load('network', 'wireless');
	return { uci, api };
}
test('bridge preparation stages device/interface creation without RPC writes', async () => {
	const { uci, api } = await model({ network: {}, wireless: {} });
	expect(prepareBridge(uci, 'br-data', ['eth2'], {}, () => true)).toBeNull();
	const device = uci.sections('network', 'device')[0]!,
		network = uci.sections('network', 'interface')[0]!;
	expect(device.name).toBe('br-data');
	expect(device.ports).toEqual(['eth2']);
	expect(network.proto).toBe('none');
	expect(network.device).toBe('br-data');
	expect(api.set).not.toHaveBeenCalled();
	expect(api.add).not.toHaveBeenCalled();
});
test('selected wired and Wi-Fi membership moves are staged while unrelated ports remain', async () => {
	const { uci } = await model({
		network: {
			lan_dev: section('lan_dev', 'device', {
				type: 'bridge',
				name: 'br-lan',
				ports: ['eth0', 'eth1'],
			}),
		},
		wireless: {
			wifi: section('wifi', 'wifi-iface', { ssid: 'Data', network: ['lan', 'guest'] }),
		},
	});
	expect(
		prepareBridge(
			uci,
			'br-data',
			['eth0', 'phy0-ap1'],
			{ radio0: { interfaces: [{ ifname: 'phy0-ap1', section: 'wifi' }] } },
			() => true,
		),
	).toBeNull();
	expect(uci.get('network', 'lan_dev', 'ports')).toEqual(['eth1']);
	expect(uci.sections('network', 'device').find((d) => d.name === 'br-data')?.ports).toEqual([
		'eth0',
	]);
	expect(uci.get('wireless', 'wifi', 'network')).toBe('nuci_dcw_br_data');
});
test('permission and configuration conflicts leave the staging model unchanged', async () => {
	const { uci } = await model({
		network: { other: section('other', 'device', { name: 'br-data', type: '8021q' }) },
		wireless: {},
	});
	expect(prepareBridge(uci, 'br-data', ['eth0'], {}, () => false)).toBe('dcwapd.prepare_denied');
	expect(uci.changes()).toEqual([]);
	expect(prepareBridge(uci, 'br-data', ['eth0'], {}, () => true)).toBe('dcwapd.conflict');
	expect(uci.changes()).toEqual([]);
});
