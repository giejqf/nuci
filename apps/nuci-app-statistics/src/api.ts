// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.statistics (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.statistics.json).

import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Job {
	name: string;
	running: boolean;
	log?: string;
	rc?: number | null;
}
export interface Status {
	enabled: boolean;
	running: boolean;
	/** The rrdtool command line tool (rrdtool1) is installed; the graphs need it. */
	rrdtool: boolean;
	/** Installed collectd-mod-* modules among the ones the page configures (plus rrdtool). */
	installed: string[];
	hostname: string | null;
	/** Path of a hand-written collectd.conf that replaces the uci settings. */
	custom_config: string | null;
	/** Directory of the rrdtool plugin; null when it is not set (collectd then writes nowhere useful). */
	datadir: string | null;
	/** The host directory read (collectd's Hostname). */
	host: string | null;
	bytes: number;
	files: number;
	log: string[];
	job: Job;
}
export interface Source {
	plugin: string;
	instance: string;
	/** RRD files of the instance without the ".rrd" suffix, e.g. "cpu-idle". */
	files: string[];
}
export interface Sources {
	datadir: string | null;
	host: string | null;
	hosts: string[];
	sources: Source[];
}
export interface SeriesRow {
	file: string;
	type: string;
	type_instance: string;
	ds: string;
	/** null: unknown (nothing collected then). */
	values: (number | null)[];
}
export interface SeriesData {
	host: string;
	plugin: string;
	instance: string;
	since: number;
	/** Seconds between two points. */
	step: number;
	/** Unix timestamps in seconds, one per value. */
	times: number[];
	series: SeriesRow[];
}
export interface SeriesQuery {
	plugin: string;
	instance?: string;
	/** Only data sets of this collectd type (e.g. "if_octets"). */
	type?: string;
	/** Seconds back from now. */
	since?: number;
	/** About how many points per series. */
	points?: number;
}

export const statisticsApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.statistics', 'status'),
	sources: () => host.call<Sources>('nuci.statistics', 'sources'),
	series: (q: SeriesQuery) =>
		host.call<SeriesData>('nuci.statistics', 'series', { ...q, instance: q.instance ?? '' }),
	service: (action: ServiceAction) => host.call<Job>('nuci.statistics', 'service', { action }),
});
