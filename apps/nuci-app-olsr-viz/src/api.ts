// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface GraphNode {
	ip: string;
	hostname: string;
	metric: number;
	local: boolean;
	hnas: string[];
}

export interface GraphEdge {
	from: string;
	to: string;
	etx: string;
}

export interface GraphResponse {
	running: boolean;
	port: number;
	nodes: GraphNode[];
	edges: GraphEdge[];
}

export const olsrVizApi = (host: HostContext) => ({
	graph: () => host.call<GraphResponse>('nuci.olsr-viz', 'graph'),
});
