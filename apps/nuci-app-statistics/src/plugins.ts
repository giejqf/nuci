// SPDX-License-Identifier: Apache-2.0
//
// The collectd plugins the page configures: a uci section of type "plugin"
// named like the plugin (collectd's init script reads exactly that), and what
// a newly enabled one starts with.

import type { getNuciContext } from '@nuci/ui';

type Uci = ReturnType<typeof getNuciContext>['uci'];

export interface PluginDef {
	name: string;
	/** Options written when the plugin is switched on and does not have them yet. */
	defaults?: Record<string, string | string[]>;
}

/** The storage plugin: without it nothing is kept. */
export const RRDTOOL: PluginDef = { name: 'rrdtool', defaults: { DataDir: '/tmp/rrd' } };

/** What can be measured. */
export const PLUGINS: PluginDef[] = [
	{ name: 'cpu' },
	{ name: 'memory' },
	{ name: 'load' },
	{ name: 'interface' },
	{ name: 'df', defaults: { MountPoint: ['/overlay', '/tmp'] } },
	{ name: 'ping' },
	{ name: 'thermal' },
];

export const isOn = (uci: Uci, p: PluginDef): boolean =>
	['1', 'on', 'true', 'yes', 'enabled'].includes(
		String(uci.get('collectd', p.name, 'enable') ?? ''),
	);

/** A plugin is a uci section named after it; turning it on creates it if needed. */
export function setPlugin(uci: Uci, p: PluginDef, on: boolean): void {
	if (!uci.getSection('collectd', p.name)) {
		if (on) uci.add('collectd', 'plugin', p.name, { enable: '1', ...p.defaults });
		return;
	}
	uci.set('collectd', p.name, 'enable', on ? '1' : '0');
	if (!on) return;
	for (const [option, value] of Object.entries(p.defaults ?? {}))
		if (uci.get('collectd', p.name, option) === undefined)
			uci.set('collectd', p.name, option, value);
}
