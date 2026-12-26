// SPDX-License-Identifier: Apache-2.0
//
// What the page knows about the uci configurations olsrd and olsrd6.

import type { NuciContext } from '@nuci/ui';
import type { Target } from './api';

export const DAEMONS: { cfg: Target; title: string; help: string }[] = [
	{ cfg: 'olsrd', title: 'olsr.v4', help: 'olsr.v4_help' },
	{ cfg: 'olsrd6', title: 'olsr.v6', help: 'olsr.v6_help' },
];

type UciView = NuciContext['uci'];

const main = (uci: UciView, cfg: Target) => uci.sections(cfg, 'olsrd')[0];

/** Both daemons are one program, which speaks IPv4 unless told otherwise. */
export function wrongIpVersion(uci: UciView, cfg: Target): boolean {
	const version = String(main(uci, cfg)?.IpVersion ?? '4');
	return version !== (cfg === 'olsrd6' ? '6' : '4');
}

/** Earlier NuCI releases wrote `FibMetric`; olsrd only knows `FIBMetric` and refuses to start. */
export function hasMisspelledMetric(uci: UciView, cfg: Target): boolean {
	return main(uci, cfg)?.FibMetric !== undefined;
}

/** The init scripts' idea of a true flag (config_get_bool). */
export function isOn(value: unknown): boolean {
	return ['1', 'on', 'true', 'enabled', 'yes'].includes(String(value ?? ''));
}

/** "olsrd_jsoninfo.so.1.1" → "jsoninfo". */
export function pluginName(library: string): string {
	return library.replace(/^olsrd_/, '').replace(/\.so.*$/, '');
}

const PORTS: Record<string, [string, string]> = {
	jsoninfo: ['9090', '9091'],
	txtinfo: ['2006', '2007'],
	httpinfo: ['1978', '1979'],
};

/** Whether the plugin answers requests on a TCP port. */
export function hasPort(library: string): boolean {
	return pluginName(library) in PORTS;
}

/** The two daemons must share neither ports nor files. */
export function pluginDefaults(cfg: Target, library: string): Record<string, string> {
	if (pluginName(library) === 'nameservice' && cfg === 'olsrd6')
		return {
			hosts_file: '/var/run/hosts_olsr6',
			services_file: '/var/run/services_olsr6',
		};
	const ports = PORTS[pluginName(library)];
	if (!ports) return {};
	return cfg === 'olsrd6'
		? { port: ports[1], accept: '::1' }
		: { port: ports[0], accept: '127.0.0.1' };
}

export function jsoninfoDefaults(cfg: Target, installed: string[]): Record<string, string> {
	const library = installed.find((l) => pluginName(l) === 'jsoninfo') ?? 'olsrd_jsoninfo.so.1.1';
	return { library, ...pluginDefaults(cfg, library) };
}
