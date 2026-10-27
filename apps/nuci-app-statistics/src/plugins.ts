// SPDX-License-Identifier: Apache-2.0
//
// The collectd plugins the page configures: a uci section of type "plugin"
// named like the plugin (collectd's init script reads exactly that), and what
// a newly enabled one starts with.

export interface PluginDef {
	name: string;
	/** Options written when the plugin is switched on and does not have them yet. */
	defaults?: Record<string, string | string[]>;
}

/** The storage plugin: without it nothing is kept. */
export const RRDTOOL: PluginDef = { name: 'rrdtool', defaults: { DataDir: '/tmp/rrd' } };

/** The plugins listed under Settings → Plugins. */
export const PLUGINS: PluginDef[] = [
	{ name: 'cpu' },
	{ name: 'memory' },
	{ name: 'load' },
	{ name: 'interface' },
	{ name: 'df', defaults: { MountPoint: ['/overlay', '/tmp'] } },
	{ name: 'ping' },
	{ name: 'thermal' },
];
