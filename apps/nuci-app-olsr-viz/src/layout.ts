// SPDX-License-Identifier: Apache-2.0
import type { GraphEdge, GraphNode } from './api';

export interface PositionedNode extends GraphNode {
	x: number;
	y: number;
}

export interface PositionedEdge extends GraphEdge {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	color: string;
}

export function etxColor(etxRaw: string): string {
	const v = Number(etxRaw);
	if (!Number.isFinite(v) || v <= 0) return '#dc2626';
	if (v < 2) return '#16a34a';
	if (v < 5) return '#ca8a04';
	if (v < 10) return '#ea580c';
	return '#dc2626';
}

export function layoutGraph(
	nodes: GraphNode[],
	edges: GraphEdge[],
	maxMetric: number,
	width = 640,
	height = 400,
): { nodes: PositionedNode[]; edges: PositionedEdge[] } {
	const visible = nodes.filter((n) => n.local || n.metric <= maxMetric);
	const cx = width / 2;
	const cy = height / 2;
	const byRing: Record<number, GraphNode[]> = {};
	for (const n of visible) {
		const ring = n.local ? 0 : Math.min(Math.max(n.metric, 1), 6);
		if (!byRing[ring]) byRing[ring] = [];
		byRing[ring].push(n);
	}

	const posMap: Record<string, PositionedNode> = {};
	const positioned: PositionedNode[] = [];
	const rings = Object.keys(byRing)
		.map(Number)
		.sort((a, b) => a - b);

	for (const ring of rings) {
		const group = byRing[ring] ?? [];
		const first = group[0];
		if (ring === 0 && group.length === 1 && first) {
			const p: PositionedNode = { ...first, x: cx, y: cy };
			posMap[p.ip] = p;
			positioned.push(p);
			continue;
		}
		const radius = Math.min(width, height) * 0.13 * (ring === 0 ? 0.5 : ring);
		for (let i = 0; i < group.length; i++) {
			const item = group[i];
			if (!item) continue;
			const angle = (2 * Math.PI * i) / group.length - Math.PI / 2;
			const p: PositionedNode = {
				...item,
				x: Math.round(cx + radius * Math.cos(angle)),
				y: Math.round(cy + radius * Math.sin(angle)),
			};
			posMap[p.ip] = p;
			positioned.push(p);
		}
	}

	const positionedEdges: PositionedEdge[] = [];
	for (const e of edges) {
		const a = posMap[e.from];
		const b = posMap[e.to];
		if (!a || !b) continue;
		positionedEdges.push({
			...e,
			x1: a.x,
			y1: a.y,
			x2: b.x,
			y2: b.y,
			color: etxColor(e.etx),
		});
	}

	return { nodes: positioned, edges: positionedEdges };
}
