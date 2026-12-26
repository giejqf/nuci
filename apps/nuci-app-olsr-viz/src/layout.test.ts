// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { GraphNode } from './api';
import { COLUMN, layoutGraph, linkKind, ROW } from './layout';

const node = (ip: string, metric: number | null, local = false): GraphNode => ({
	ip,
	hostname: '',
	metric,
	local,
	hnas: [],
});
const link = (from: string, to: string, etx = '1.000') => ({ from, to, etx });

describe('olsr-viz layout', () => {
	it('sorts links by their ETX', () => {
		expect(linkKind('1.000')).toBe('good');
		expect(linkKind('3.200')).toBe('fair');
		expect(linkKind('7.500')).toBe('poor');
		expect(linkKind('INFINITE')).toBe('poor');
	});

	it('puts this router on top and a row per hop below it', () => {
		const g = layoutGraph(
			[node('d', 4), node('b', 1), node('a', 0, true)],
			[link('a', 'b'), link('b', 'd', '2.500')],
			3,
			600,
		);
		expect(g.nodes.map((n) => n.ip)).toEqual(['a', 'b']);
		expect(g.nodes[0]!.x).toBe(g.nodes[1]!.x);
		expect(g.nodes[1]!.y - g.nodes[0]!.y).toBe(ROW);
		expect(g.edges).toHaveLength(1);
		expect(g.width).toBe(600);
	});

	it('gives every router its own room, however many there are', () => {
		const names = Array.from({ length: 12 }, (_, i) => `n${i}`);
		const g = layoutGraph(
			[node('a', 0, true), ...names.map((n) => node(n, 1))],
			names.map((n) => link('a', n)),
			Infinity,
			300,
		);
		const xs = g.nodes.slice(1).map((n) => n.x);
		for (let i = 1; i < xs.length; i++)
			expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(COLUMN - 1);
		expect(g.width).toBeGreaterThan(1200);
		expect(Math.max(...xs) + COLUMN / 2).toBeLessThanOrEqual(g.width);
	});

	it('hangs a router below its best neighbor and bends links within a row', () => {
		const g = layoutGraph(
			[node('a', 0, true), node('b', 1), node('c', 1), node('d', 2)],
			[
				link('a', 'b'),
				link('a', 'c'),
				link('b', 'd', '9.000'),
				link('c', 'd'),
				link('b', 'c'),
			],
			Infinity,
			600,
		);
		const x = Object.fromEntries(g.nodes.map((n) => [n.ip, n.x]));
		expect(x.d).toBe(x.c);
		const within = g.edges.find((e) => e.from === 'b' && e.to === 'c')!;
		expect(within.labelY).toBeLessThan(g.nodes.find((n) => n.ip === 'b')!.y);
	});

	it('keeps routers without a route in a last row of their own', () => {
		const g = layoutGraph([node('a', 0, true), node('x', null)], [], Infinity, 300);
		expect(g.rows.map((r) => r.hops)).toEqual([0, null]);
		expect(layoutGraph([node('a', 0, true), node('x', null)], [], 5, 300).nodes).toHaveLength(
			1,
		);
		expect(layoutGraph([], [], Infinity, 300).rows).toEqual([]);
	});
});
