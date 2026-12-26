// SPDX-License-Identifier: Apache-2.0
import type { HostUci } from '@nuci/app-sdk';
type Model = Pick<HostUci, 'sections' | 'getSection' | 'add'>;
export function prepareDocker(uci: Model, canWrite: (config: string) => boolean): string | null {
	if (!canWrite('network') || !canWrite('firewall')) return 'dockerman.prepare_denied';
	const device = uci.sections('network', 'device').find((s) => s.name === 'docker0'),
		iface = uci.getSection('network', 'docker'),
		zone = uci.getSection('firewall', 'docker');
	if (
		(device && device.type !== 'bridge') ||
		(iface && (iface['.type'] !== 'interface' || iface.device !== 'docker0')) ||
		(zone &&
			(zone['.type'] !== 'zone' ||
				zone.name !== 'docker' ||
				(!Array.isArray(zone.network) && zone.network !== 'docker') ||
				(Array.isArray(zone.network) && !zone.network.includes('docker'))))
	)
		return 'dockerman.conflict';
	if (!device && uci.getSection('network', 'nuci_docker_bridge')) return 'dockerman.conflict';
	if (!device)
		uci.add('network', 'device', 'nuci_docker_bridge', {
			type: 'bridge',
			name: 'docker0',
			bridge_empty: '1',
		});
	if (!iface)
		uci.add('network', 'interface', 'docker', { device: 'docker0', proto: 'none', auto: '0' });
	if (!zone)
		uci.add('firewall', 'zone', 'docker', {
			name: 'docker',
			network: ['docker'],
			input: 'ACCEPT',
			output: 'ACCEPT',
			forward: 'ACCEPT',
		});
	return null;
}

/** The docker0 bridge, its interface and its firewall zone all exist already. */
export function networkPrepared(uci: Pick<HostUci, 'sections' | 'getSection'>): boolean {
	return (
		uci.sections('network', 'device').some((s) => s.name === 'docker0') &&
		!!uci.getSection('network', 'docker') &&
		!!uci.getSection('firewall', 'docker')
	);
}
