// SPDX-License-Identifier: Apache-2.0
import type { HostUci } from '@nuci/app-sdk';
import type { Radio } from './api';
import { deviceValid, words } from './validate';
type Model = Pick<HostUci, 'sections' | 'getSection' | 'set' | 'add'>;
const list = (v: unknown): string[] =>
	Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : words(v);
export function prepareBridge(
	uci: Model,
	bridge: string,
	ports: string[],
	radios: Record<string, Radio>,
	canWrite: (config: string) => boolean,
): string | null {
	if (!canWrite('network')) return 'dcwapd.prepare_denied';
	if (!deviceValid(bridge) || ports.some((p) => !deviceValid(p) || p === bridge))
		return 'dcwapd.invalid';
	const devices = uci.sections('network', 'device'),
		interfaces = uci.sections('network', 'interface'),
		wifiSections = uci.sections('wireless', 'wifi-iface');
	const wireless = Object.values(radios)
		.flatMap((r) => r.interfaces ?? [])
		.filter((w) => w.ifname && ports.includes(w.ifname));
	if (wireless.length && !canWrite('wireless')) return 'dcwapd.prepare_denied';
	if (wireless.some((w) => !w.section || !wifiSections.some((s) => s['.name'] === w.section)))
		return 'dcwapd.conflict';
	const wired = ports.filter((p) => !wireless.some((w) => w.ifname === p)),
		key = bridge.replace(/[^A-Za-z0-9_]/g, '_'),
		device = devices.find((d) => d.name === bridge),
		iface = interfaces.find(
			(s) => s.device === bridge || (s.type === 'bridge' && `br-${s['.name']}` === bridge),
		);
	if (device && device.type !== 'bridge') return 'dcwapd.conflict';
	const deviceName = device?.['.name'] ?? `nuci_dcwdev_${key}`,
		networkName = iface?.['.name'] ?? `nuci_dcw_${key}`;
	if (
		(!device && uci.getSection('network', deviceName)) ||
		(!iface && uci.getSection('network', networkName))
	)
		return 'dcwapd.conflict';
	const finalPorts = [
		...new Set([...list(device?.ports), ...list(iface?.ifname), ...wired]),
	].filter((p) => !wireless.some((w) => w.ifname === p));
	// Compute and validate everything before staging the first change.
	if (!device)
		uci.add('network', 'device', deviceName, {
			type: 'bridge',
			name: bridge,
			bridge_empty: '1',
			ports: finalPorts,
		});
	else uci.set('network', deviceName, 'ports', finalPorts);
	if (!iface) uci.add('network', 'interface', networkName, { proto: 'none', device: bridge });
	else if (iface.type === 'bridge') {
		uci.set('network', networkName, 'type', null);
		uci.set('network', networkName, 'ifname', null);
		uci.set('network', networkName, 'device', bridge);
	}
	for (const old of devices)
		if (old['.name'] !== deviceName && old.type === 'bridge') {
			const before = list(old.ports),
				after = before.filter((p) => !wired.includes(p));
			if (before.length !== after.length) uci.set('network', old['.name'], 'ports', after);
		}
	for (const w of wireless) uci.set('wireless', w.section!, 'network', networkName);
	return null;
}
