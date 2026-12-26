// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface GraphNode {
	ip: string;
	hostname: string;
	/** Hops from this router; null without a route. */
	metric: number | null;
	local: boolean;
	/** Networks the router announces, in CIDR notation. */
	hnas: string[];
}

export interface GraphEdge {
	from: string;
	to: string;
	/** As txtinfo writes it: "1.000" or "INFINITE". */
	etx: string;
}

export interface GraphResponse {
	running: boolean;
	port: number;
	nodes: GraphNode[];
	edges: GraphEdge[];
	truncated: boolean;
}

export const olsrVizApi = (host: HostContext) => ({
	graph: () => host.call<GraphResponse>('nuci.olsr-viz', 'graph'),
});
