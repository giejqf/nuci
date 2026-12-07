// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { etxColor, layoutGraph } from './layout';

describe('olsr-viz layout', () => {
	it('maps ETX thresholds to quality colors', () => {
		expect(etxColor('1.000')).toBe('#16a34a');
		expect(etxColor('3.200')).toBe('#ca8a04');
		expect(etxColor('7.500')).toBe('#ea580c');
		expect(etxColor('INFINITE')).toBe('#dc2626');
	});

	it('places local node at center and filters distant nodes by maxMetric', () => {
		const nodes = [
			{ ip: '192.168.1.1', hostname: 'gw', metric: 0, local: true, hnas: ['10.0.0.0/24'] },
			{ ip: '192.168.1.2', hostname: 'hop1', metric: 1, local: false, hnas: [] },
			{ ip: '192.168.1.3', hostname: 'hop4', metric: 4, local: false, hnas: [] },
		];
		const edges = [
			{ from: '192.168.1.1', to: '192.168.1.2', etx: '1.000' },
			{ from: '192.168.1.2', to: '192.168.1.3', etx: '2.500' },
		];
		const res = layoutGraph(nodes, edges, 3, 640, 400);
		expect(res.nodes.map((n) => n.ip)).toEqual(['192.168.1.1', '192.168.1.2']);
		expect(res.nodes[0]?.x).toBe(320);
		expect(res.nodes[0]?.y).toBe(200);
		expect(res.edges).toHaveLength(1);
	});
});
