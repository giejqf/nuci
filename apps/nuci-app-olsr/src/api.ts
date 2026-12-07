// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Target = 'olsrd' | 'olsrd6';
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface DaemonState {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	port: number;
}

export interface Status {
	v4: DaemonState;
	v6: DaemonState;
	has_ipip: boolean;
	plugins: string[];
	networks: string[];
	job: Job;
}

export interface JsonInfoSnapshot {
	pid?: number;
	timeSinceStartup?: number;
	version?: { releaseVersion?: string; version?: string };
	config?: { mainIp?: string; olsrPort?: number };
	interfaces?: Array<{
		name?: string;
		configured?: boolean;
		olsrInterface?: {
			up?: boolean;
			ipAddress?: string;
			ipv4Netmask?: string;
			mtu?: number;
			mode?: string;
			wireless?: boolean;
		};
	}>;
	links?: Array<{
		localIP?: string;
		remoteIP?: string;
		linkQuality?: number;
		neighborLinkQuality?: number;
		linkCost?: number;
	}>;
	neighbors?: Array<{
		ipv4Address?: string;
		ipv6Address?: string;
		symmetric?: boolean;
		multiPointRelay?: boolean;
		multiPointRelaySelector?: boolean;
		willingness?: number;
		twoHopNeighborCount?: number;
	}>;
	routes?: Array<{
		destination?: string;
		genmask?: number;
		gateway?: string;
		metric?: number;
		rtpMetricCost?: number;
		networkInterface?: string;
	}>;
	hna?: Array<{
		destination?: string;
		genmask?: number;
		gateway?: string;
	}>;
	mid?: Array<{
		ipAddress?: string;
		aliases?: Array<{ ipAddress?: string }>;
	}>;
	topology?: Array<{
		destinationIP?: string;
		lastHopIP?: string;
		linkQuality?: number;
		neighborLinkQuality?: number;
		tcEdgeCost?: number;
	}>;
	gateways?: {
		ipv4?: Array<Record<string, unknown>>;
		ipv6?: Array<Record<string, unknown>>;
	};
}

export interface InfoResult {
	table: string;
	v4: JsonInfoSnapshot | null;
	v6: JsonInfoSnapshot | null;
	hosts: Record<string, string>;
}

export const olsrApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.olsr', 'status'),
	info: (table = 'all') => host.call<InfoResult>('nuci.olsr', 'info', { table }),
	service: (target: Target, action: Action) =>
		host.call<Job>('nuci.olsr', 'service', { target, action }),
});
