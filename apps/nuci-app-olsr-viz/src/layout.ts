// SPDX-License-Identifier: Apache-2.0
//
// Draws the mesh as a tree of shortest paths: this router on top, a row per
// hop below it. Every router without followers gets a column of its own, so
// labels never overlap; the remaining links are drawn over the tree.

import type { GraphEdge, GraphNode } from './api';

const LEFT = 56;
const RIGHT = 8;
const TOP = 28;
export const COLUMN = 104;
export const ROW = 104;
const LABELS = 44;

export type LinkKind = 'good' | 'fair' | 'poor';

export interface PositionedNode extends GraphNode {
	x: number;
	y: number;
}

export interface PositionedEdge extends GraphEdge {
	kind: LinkKind;
	/** SVG path between the two routers. */
	path: string;
	labelX: number;
	labelY: number;
}

export interface Layout {
	width: number;
	height: number;
	rows: { hops: number | null; y: number }[];
	nodes: PositionedNode[];
	edges: PositionedEdge[];
}

export function linkKind(etx: string): LinkKind {
	const v = Number(etx);
	if (!Number.isFinite(v) || v <= 0 || v >= 4) return 'poor';
	return v < 2 ? 'good' : 'fair';
}

const cost = (etx: string) => {
	const v = Number(etx);
	return Number.isFinite(v) && v > 0 ? v : Infinity;
};

export function layoutGraph(
	nodes: GraphNode[],
	edges: GraphEdge[],
	maxHops: number,
	minWidth: number,
): Layout {
	const hopsOf = (n: GraphNode) => (n.local ? 0 : (n.metric ?? Infinity));
	const visible = nodes.filter((n) => hopsOf(n) <= maxHops).sort((a, b) => hopsOf(a) - hopsOf(b));
	const byIp = new Map(visible.map((n) => [n.ip, n]));
	const links = edges.filter((e) => byIp.has(e.from) && byIp.has(e.to));

	// The parent of a router is the neighbor one hop closer with the best link.
	const children = new Map<string, GraphNode[]>();
	const roots: GraphNode[] = [];
	for (const n of visible) {
		let parent: { ip: string; cost: number } | null = null;
		for (const e of links) {
			const other = e.from === n.ip ? e.to : e.to === n.ip ? e.from : null;
			if (!other || hopsOf(byIp.get(other)!) !== hopsOf(n) - 1) continue;
			if (!parent || cost(e.etx) < parent.cost) parent = { ip: other, cost: cost(e.etx) };
		}
		if (parent) children.set(parent.ip, [...(children.get(parent.ip) ?? []), n]);
		else roots.push(n);
	}

	const columns = new Map<string, number>();
	let next = 0;
	const place = (n: GraphNode): number => {
		const own = (children.get(n.ip) ?? []).map(place);
		const column = own.length ? (own[0]! + own.at(-1)!) / 2 : next++;
		columns.set(n.ip, column);
		return column;
	};
	roots.forEach(place);

	const width = Math.max(minWidth, LEFT + RIGHT + COLUMN * next);
	const step = next ? (width - LEFT - RIGHT) / next : 0;
	const levels = [...new Set(visible.map(hopsOf))];
	const rows = levels.map((hops, i) => ({
		hops: Number.isFinite(hops) ? hops : null,
		y: TOP + i * ROW,
	}));

	const placed = visible.map((n) => ({
		...n,
		x: Math.round(LEFT + step * (columns.get(n.ip)! + 0.5)),
		y: TOP + levels.indexOf(hopsOf(n)) * ROW,
	}));
	const at = new Map(placed.map((n) => [n.ip, n]));

	return {
		width,
		height: TOP + Math.max(0, rows.length - 1) * ROW + LABELS,
		rows,
		nodes: placed,
		edges: links.map((e) => {
			const a = at.get(e.from)!;
			const b = at.get(e.to)!;
			const x = (a.x + b.x) / 2;
			const y = (a.y + b.y) / 2;
			// Links within a row bend upwards, around the routers between them.
			const bend = a.y === b.y ? 56 : 0;
			return {
				...e,
				kind: linkKind(e.etx),
				path: `M${a.x} ${a.y}Q${x} ${y - bend} ${b.x} ${b.y}`,
				labelX: x,
				labelY: y - bend / 2,
			};
		}),
	};
}
