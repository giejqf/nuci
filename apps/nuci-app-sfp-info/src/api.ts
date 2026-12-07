// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface SfpChannel {
	channel: number;
	bias_current_ma: number | null;
	tx_power_mw: number | null;
	tx_power_dbm: number | null;
	rx_power_mw: number | null;
	rx_power_dbm: number | null;
}

export interface SfpModule {
	iface: string;
	present: boolean;
	identifier: string;
	connector: string | null;
	wavelength: number | null;
	vendor_name: string | null;
	vendor_oui: string | null;
	vendor_pn: string | null;
	vendor_rev: string | null;
	vendor_sn: string | null;
	date_code: string | null;
	transceiver_type: string[];
	diagnostics: {
		temperature_c: number | null;
		voltage_v: number | null;
		bias_current_ma: number | null;
		tx_power_mw: number | null;
		tx_power_dbm: number | null;
		rx_power_mw: number | null;
		rx_power_dbm: number | null;
	};
	channels: SfpChannel[];
	alarms: Record<string, boolean>;
	warnings: Record<string, boolean>;
	thresholds: Record<string, number | null>;
}

export interface SfpListResponse {
	installed: boolean;
	interfaces_scanned: string[];
	modules: SfpModule[];
}

export const sfpApi = (host: HostContext) => ({
	list: () => host.call<SfpListResponse>('nuci.sfp-info', 'list'),
});
