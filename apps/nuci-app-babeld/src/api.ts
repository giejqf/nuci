// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Job {
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Neighbour {
	family: string;
	address: string;
	device: string;
	hello_reach: number | null;
	uhello_reach: number | null;
	rxcost: number | null;
	txcost: number | null;
	rtt: string;
	up: boolean;
}
export interface Route {
	family: string;
	address: string;
	source: string;
	metric: number | null;
	smoothed_metric: number | null;
	refmetric: number | null;
	id: string;
	seqno: number | null;
	age: number | null;
	via: string;
	nexthop: string;
	installed: boolean;
	feasible: boolean;
}
export interface XRoute {
	family: string;
	address: string;
	source: string;
	metric: number | null;
}
export interface Status {
	running: boolean;
	enabled: boolean;
	available: boolean;
	info: { version: string; id: string; host: string };
	neighbours: Neighbour[];
	routes: Route[];
	xroutes: XRoute[];
	truncated: boolean;
	devices: string[];
	interfaces: string[];
	config_valid: boolean;
	job: Job;
}
export interface Report {
	text: string;
	truncated: boolean;
}
export const babeldApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.babeld', 'status'),
	service: (action: Action) => host.call<Job>('nuci.babeld', 'service', { action }),
	report: () => host.call<Report>('nuci.babeld', 'report'),
});
