// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.mwan3 (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.mwan3.json).

import type { HostContext } from '@nuci/app-sdk';

export interface Target {
	ip: string;
	/** The tracker's verdict for this target: "up", "down", "skipped" or "unknown". */
	state: string;
	/** Milliseconds / percent; only measured when quality checking is on. */
	latency: number | null;
	loss: number | null;
}
export interface IfaceState {
	name: string;
	enabled: boolean;
	family: string;
	/** "online", "offline", "connecting", "disconnecting", "disabled" or "unknown" (not running). */
	status: string;
	/** "active", "paused", "down" or "disabled" (no targets). */
	tracking: string;
	/** Seconds since the interface came online / went offline (0: not). */
	online: number;
	offline: number;
	score: number | null;
	lost: number | null;
	turn: number | null;
	targets: Target[];
	/** netifd's view of the interface. */
	up: boolean;
	uptime: number;
}
export interface PolicyMember {
	interface: string;
	percent: number;
}
export interface PolicyState {
	name: string;
	/** Members that are in use now, with their share of the traffic. */
	members: PolicyMember[];
	/** What happens when no member is usable ("unreachable", "blackhole", "default"). */
	fallback: string | null;
}
export interface LogLine {
	time: string;
	level: string;
	source: string;
	text: string;
}
export interface Job {
	name: string;
	running: boolean;
	log?: string;
	rc?: number | null;
}
export interface Status {
	enabled: boolean;
	running: boolean;
	interfaces: IfaceState[];
	policies: { ipv4: PolicyState[]; ipv6: PolicyState[] };
	log: LogLine[];
	job: Job;
}
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export const mwan3Api = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.mwan3', 'status'),
	service: (action: Action) => host.call<Job>('nuci.mwan3', 'service', { action }),
});

/** A whole number within bounds (empty is fine: the option is unset). */
export const intIn =
	(min: number, max: number) =>
	(v: string): string | null =>
		v === ''
			? null
			: /^[0-9]{1,9}$/.test(v) && +v >= min && +v <= max
				? null
				: 'mwan3.int_range';

/** Ports for iptables multiport: "80", "80,443", "1000:2000" (at most 15 entries). */
export const portList = (v: string): string | null => {
	if (v === '') return null;
	const items = v.split(',');
	if (items.length > 15) return 'mwan3.ports_invalid';
	for (const item of items) {
		const m = /^([0-9]{1,5})(?::([0-9]{1,5}))?$/.exec(item);
		if (!m) return 'mwan3.ports_invalid';
		const a = +m[1]!;
		const b = m[2] === undefined ? a : +m[2];
		if (a < 1 || b > 65535 || a > b) return 'mwan3.ports_invalid';
	}
	return null;
};

/** Section names double as netifd interface names and iptables chain parts (max. 15). */
export const sectionName = (v: string): string | null =>
	/^[A-Za-z0-9_]{1,15}$/.test(v) ? null : 'mwan3.name_invalid';
