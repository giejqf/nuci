// SPDX-License-Identifier: Apache-2.0
import type { WifiStationRecord } from './api';

export type StationFilter = 'all' | 'connected' | 'disconnected';

export function filterStations(
	list: WifiStationRecord[],
	state: StationFilter,
	query: string,
): WifiStationRecord[] {
	const q = query.trim().toLowerCase();
	return list.filter((item) => {
		if (state === 'connected' && !item.connected) return false;
		if (state === 'disconnected' && item.connected) return false;
		if (!q) return true;
		return (
			item.mac.toLowerCase().includes(q) ||
			item.hostname.toLowerCase().includes(q) ||
			item.ipv4.toLowerCase().includes(q) ||
			item.network.toLowerCase().includes(q) ||
			item.ifname.toLowerCase().includes(q)
		);
	});
}

export function formatTimestamp(epoch: number): string {
	if (!Number.isFinite(epoch) || epoch <= 0) return '-';
	return new Date(epoch * 1000).toLocaleString();
}
