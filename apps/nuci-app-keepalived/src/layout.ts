// SPDX-License-Identifier: Apache-2.0
//
// Where the settings of the schema appear: tabs, groups in a dialog, columns
// of the lists, and what a new entry starts with.

/** Section types per tab, in the order they are needed. */
export const tabs: Record<string, string[]> = {
	general: ['globals'],
	vrrp: ['vrrp_instance', 'vrrp_sync_group', 'peer'],
	addresses: ['ipaddress', 'route', 'static_ipaddress', 'static_routes'],
	tracking: ['track_interface', 'track_script', 'vrrp_script', 'interface_up_down_delays'],
	balancing: ['virtual_server', 'real_server', 'url'],
};

interface Group {
	/** Heading keepalived.group_<id>; the first group of an entry has none. */
	id?: string;
	fields: string[];
}

export const groups: Record<string, Group[]> = {
	globals: [
		{ fields: ['enabled'] },
		{
			fields: [
				'router_id',
				'vrrp_startup_delay',
				'vrrp_mcast_group4',
				'vrrp_mcast_group6',
				'alt_config_file',
				'linkbeat_use_polling',
			],
		},
		{
			id: 'email',
			fields: [
				'notification_email',
				'notification_email_from',
				'smtp_server',
				'smtp_connect_timeout',
			],
		},
	],
	vrrp_instance: [
		{
			fields: [
				'name',
				'interface',
				'virtual_router_id',
				'state',
				'priority',
				'advert_int',
				'version',
				'preempt_delay',
				'nopreempt',
				'smtp_alert',
			],
		},
		{
			id: 'addresses',
			fields: ['virtual_ipaddress', 'virtual_ipaddress_excluded', 'virtual_routes'],
		},
		{
			id: 'peers',
			fields: ['unicast_peer', 'unicast_src_ip', 'mcast_src_ip', 'auth_type', 'auth_pass'],
		},
		{ id: 'tracking', fields: ['track_interface', 'track_script', 'dont_track_primary'] },
		{
			id: 'garp',
			fields: [
				'garp_master_delay',
				'garp_master_repeat',
				'garp_master_refresh',
				'garp_master_refresh_repeat',
			],
		},
		{
			id: 'advanced',
			fields: [
				'lvs_sync_daemon_interface',
				'debug',
				'accept',
				'no_accept',
				'native_ipv6',
				'use_vmac',
				'vmac_xmit_base',
			],
		},
	],
	vrrp_sync_group: [{ fields: ['name', 'group', 'smtp_alert', 'global_tracking'] }],
	peer: [
		{ fields: ['name', 'address'] },
		{
			id: 'sync',
			fields: [
				'sync',
				'sync_mode',
				'sync_dir',
				'ssh_port',
				'ssh_key',
				'ssh_pubkey',
				'sync_list',
			],
		},
	],
	ipaddress: [{ fields: ['name', 'address', 'device', 'label_suffix', 'scope'] }],
	route: [{ fields: ['name', 'address', 'device', 'gateway', 'src_addr', 'table', 'blackhole'] }],
	static_ipaddress: [{ fields: ['address'] }],
	static_routes: [{ fields: ['route'] }],
	track_interface: [{ fields: ['name', 'value', 'weight'] }],
	track_script: [{ fields: ['name', 'value', 'weight', 'direction'] }],
	vrrp_script: [{ fields: ['name', 'script', 'interval', 'weight', 'rise', 'fall'] }],
	interface_up_down_delays: [{ fields: ['device', 'down_delay', 'up_delay'] }],
	virtual_server: [
		{
			fields: [
				'ipaddr',
				'port',
				'protocol',
				'lb_algo',
				'lb_kind',
				'delay_loop',
				'virtualhost',
				'enabled',
			],
		},
		{ id: 'servers', fields: ['real_server', 'sorry_server_ip', 'sorry_server_port'] },
		{ id: 'persistence', fields: ['persistence_timeout', 'persistence_granularity'] },
	],
	real_server: [
		{ fields: ['name', 'ipaddr', 'port', 'weight', 'enabled'] },
		{
			id: 'check',
			fields: [
				'check',
				'connect_port',
				'connect_timeout',
				'nb_get_retry',
				'delay_before_retry',
				'misc_path',
				'url',
			],
		},
	],
	url: [{ fields: ['name', 'path', 'digest'] }],
};

/** Columns that identify an entry; the rest is in its dialog. */
export const columns: Record<string, string[]> = {
	vrrp_instance: ['name', 'interface', 'virtual_router_id', 'priority', 'virtual_ipaddress'],
	vrrp_sync_group: ['name', 'group'],
	peer: ['name', 'address', 'sync'],
	ipaddress: ['name', 'address', 'device'],
	route: ['name', 'address', 'gateway', 'device'],
	static_ipaddress: ['address'],
	static_routes: ['route'],
	track_interface: ['name', 'value', 'weight'],
	track_script: ['name', 'value', 'weight'],
	vrrp_script: ['name', 'script', 'interval'],
	interface_up_down_delays: ['device', 'down_delay', 'up_delay'],
	virtual_server: ['ipaddr', 'port', 'lb_algo', 'real_server', 'enabled'],
	real_server: ['name', 'ipaddr', 'port', 'weight', 'enabled'],
	url: ['name', 'path'],
};

export const defaults: Record<string, Record<string, string>> = {
	vrrp_instance: { state: 'BACKUP', priority: '100', advert_int: '1' },
	vrrp_script: { interval: '5' },
	virtual_server: { protocol: 'TCP', lb_algo: 'rr', lb_kind: 'NAT', delay_loop: '6' },
	real_server: { weight: '1', check: 'TCP_CHECK' },
};

/** What applies while an option is unset. */
export const native: Record<string, string> = {
	state: 'BACKUP',
	priority: '100',
	advert_int: '1',
	version: '2',
	vrrp_mcast_group4: '224.0.0.18',
	vrrp_mcast_group6: 'ff02::12',
	label_suffix: 'vip',
	lb_algo: 'rr',
	protocol: 'TCP',
	scope: 'global',
	ssh_port: '22',
};

/** Options that hold when unset ("config_get_bool enabled … 1"). */
export const onByDefault = new Set(['enabled']);

/** Choices with a readable name, keepalived.choice_<value>. */
export const named = new Set([
	...[
		'PASS',
		'AH',
		'MASTER',
		'BACKUP',
		'send',
		'receive',
		'reverse',
		'noreverse',
		'NAT',
		'DR',
		'TUN',
	],
	...['HTTP_GET', 'SSL_GET', 'TCP_CHECK', 'MISC_CHECK', 'PING_CHECK'],
	...['rr', 'wrr', 'lc', 'wlc', 'sh', 'dh', 'sed', 'nq', 'lblc', 'lblcr', 'fo', 'ovf'],
]);

/** Options that mean something else in these entries than their name says elsewhere. */
const variants: Record<string, string> = {
	'static_ipaddress.address': 'addresses',
	'track_interface.value': 'interface',
	'track_script.value': 'check_script',
	'track_interface.weight': 'priority_change',
	'track_script.weight': 'priority_change',
	'vrrp_script.weight': 'priority_change',
};
/** Names the texts of a field: keepalived.field_<label> and keepalived.hint_<label>. */
export const label = (kind: string, field: string) => variants[`${kind}.${field}`] ?? field;

/** Fields with an explanation. */
export const hints = new Set([
	'priority_change',
	'alt_config_file',
	'router_id',
	'linkbeat_use_polling',
	'virtual_router_id',
	'priority',
	'nopreempt',
	'preempt_delay',
	'advert_int',
	'virtual_ipaddress_excluded',
	'unicast_peer',
	'mcast_src_ip',
	'auth_pass',
	'weight',
	'direction',
	'digest',
	'label_suffix',
	'blackhole',
	'down_delay',
	'up_delay',
	'sync_dir',
	'sync_list',
	'ssh_key',
	'delay_loop',
	'sorry_server_ip',
	'persistence_timeout',
	'use_vmac',
	'global_tracking',
	'script',
	'misc_path',
]);

/** Addresses, devices, ports and paths. */
export const mono = new Set(['cidr', 'ip', 'ipv4', 'ipv6', 'device', 'path', 'urlpath', 'int']);
