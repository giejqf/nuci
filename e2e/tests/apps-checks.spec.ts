// SPDX-License-Identifier: Apache-2.0
// Translations, accessibility on every tab and the read-only user, for the apps
// whose own tests share one file (apps, apps2 and apps3).
import { appChecks } from '../lib/app-coverage';

/** Apps without a control of their own must not let a viewer restart the service either. */
const restart = (name: string) => ({
	object: 'rc',
	method: 'init',
	args: { name, action: 'restart' },
});

appChecks({
	id: 'wireguard',
	route: 'network/wireguard',
	username: 'nuciwgview',
	ready: 'wg-tunnels',
	readonlyControls: ['wg-add'],
	control: { object: 'nuci.wireguard', method: 'genkey', args: {} },
	extraDenied: [{ object: 'nuci.wireguard', method: 'genpsk', args: {} }],
	config: { name: 'network', section: 'lan', option: 'mtu', value: '1400' },
});
appChecks({
	id: 'ddns',
	route: 'services/ddns',
	username: 'nuciddnsview',
	ready: 'ddns-services',
	readonlyControls: ['ddns-update'],
	control: { object: 'nuci.ddns', method: 'update', args: {} },
	config: { name: 'ddns', section: 'global', option: 'upd_privateip', value: '1' },
});
appChecks({
	id: 'upnp',
	route: 'services/upnp',
	username: 'nuciupnpview',
	ready: 'upnp-state',
	control: restart('miniupnpd'),
	config: { name: 'upnpd', section: 'config', option: 'enabled', value: '1' },
});
appChecks({
	id: 'sqm',
	route: 'network/sqm',
	username: 'nucisqmview',
	ready: 'sqm-queues',
	control: restart('sqm'),
	config: { name: 'sqm', section: '@queue[0]', option: 'enabled', value: '1' },
});
appChecks({
	id: 'nlbwmon',
	route: 'status/traffic',
	username: 'nucinlbwview',
	ready: 'nlbw-state',
	control: restart('nlbwmon'),
	config: { name: 'nlbwmon', section: '@nlbwmon[0]', option: 'refresh_interval', value: '5s' },
});
appChecks({
	id: 'adblock',
	route: 'services/adblock',
	username: 'nuciadblockview',
	ready: 'adblock-state',
	readonlyControls: ['adblock-reload', 'adblock-suspend', 'adblock-resume'],
	control: { object: 'nuci.adblock', method: 'run', args: { action: 'reload' } },
	extraDenied: [
		{
			object: 'nuci.adblock',
			method: 'set_list',
			args: { list: 'allow', domains: ['viewer.example'] },
		},
		{ object: 'nuci.adblock', method: 'search', args: { domain: 'viewer.example' } },
	],
	config: { name: 'adblock', section: 'global', option: 'adb_enabled', value: '1' },
});
appChecks({
	id: 'wol',
	route: 'services/wol',
	username: 'nuciwolview',
	ready: 'wol-targets',
	readonlyControls: ['wol-wake'],
	control: { object: 'nuci.wol', method: 'wake', args: { mac: '02:00:00:00:00:01' } },
	config: { name: 'etherwake', section: '@etherwake[0]', option: 'interface', value: 'lo' },
});
appChecks({
	id: 'https-dns-proxy',
	route: 'services/https-dns-proxy',
	username: 'nucidohview',
	ready: 'doh-resolvers',
	control: { object: 'nuci.https-dns-proxy', method: 'service', args: { action: 'restart' } },
	config: { name: 'https-dns-proxy', section: 'config', option: 'force_dns', value: '0' },
});
appChecks({
	id: 'frpc',
	route: 'services/frpc',
	username: 'nucifrpcview',
	ready: 'frpc-proxies',
	control: { object: 'nuci.frpc', method: 'service', args: { action: 'restart' } },
	config: { name: 'frpc', section: 'common', option: 'server_port', value: '7001' },
});
appChecks({
	id: 'minidlna',
	route: 'services/minidlna',
	username: 'nucidlnaview',
	ready: 'dlna-folders',
	readonlyControls: ['dlna-rescan', 'dlna-folder-add'],
	control: { object: 'nuci.minidlna', method: 'service', args: { action: 'restart' } },
	extraDenied: [{ object: 'nuci.minidlna', method: 'rescan', args: {} }],
	config: { name: 'minidlna', section: 'config', option: 'enabled', value: '1' },
});
appChecks({
	id: 'uhttpd',
	route: 'system/uhttpd',
	username: 'nuciuhttpdview',
	ready: 'uhttpd-running',
	readonlyControls: ['uhttpd-regenerate'],
	control: { object: 'nuci.uhttpd', method: 'regenerate', args: {} },
	config: { name: 'uhttpd', section: 'main', option: 'http_keepalive', value: '1' },
});
