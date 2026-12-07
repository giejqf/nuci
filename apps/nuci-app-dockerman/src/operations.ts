// SPDX-License-Identifier: Apache-2.0
export interface Input {
	key: string;
	type: 'text' | 'json' | 'check' | 'number';
	initial?: string;
}
export interface Operation {
	id: string;
	fields: Input[];
	upload?: boolean;
	destructive?: boolean;
}
const text = (key: string, initial = ''): Input => ({ key, type: 'text', initial }),
	json = (key: string, initial = '{}'): Input => ({ key, type: 'json', initial }),
	check = (key: string): Input => ({ key, type: 'check' });
export const operations: Operation[] = [
	{
		id: 'container.create',
		fields: [
			text('name'),
			json(
				'spec',
				'{"Image":"alpine:latest","Cmd":["sleep","3600"],"HostConfig":{"NetworkMode":"none"}}',
			),
		],
	},
	...[
		'start',
		'stop',
		'restart',
		'pause',
		'unpause',
		'kill',
		'inspect',
		'stats',
		'top',
		'changes',
		'logs',
		'export',
	].map((action) => ({
		id: `container.${action}`,
		fields: [text('id')],
		destructive: action === 'kill',
	})),
	{
		id: 'container.remove',
		fields: [text('id'), check('force'), check('volumes')],
		destructive: true,
	},
	{ id: 'container.rename', fields: [text('id'), text('name')] },
	{ id: 'container.update', fields: [text('id'), json('spec', '{"Memory":67108864}')] },
	{
		id: 'container.exec',
		fields: [text('id'), json('command', '["/bin/sh","-c","id"]'), text('user')],
	},
	{ id: 'container.console', fields: [text('id'), json('command', '["/bin/sh"]'), text('user')] },
	{ id: 'container.archive_get', fields: [text('id'), text('path', '/tmp')] },
	{ id: 'container.archive_put', fields: [text('id'), text('path', '/tmp')], upload: true },
	{ id: 'image.pull', fields: [text('image', 'alpine:latest'), text('auth')] },
	{ id: 'image.import', fields: [text('repo'), text('tag', 'latest')], upload: true },
	{ id: 'image.load', fields: [], upload: true },
	{
		id: 'image.build',
		fields: [
			text('tag'),
			text('dockerfile', 'Dockerfile'),
			json('buildargs'),
			check('nocache'),
			text('auth'),
		],
		upload: true,
	},
	{
		id: 'image.commit',
		fields: [text('container'), text('repo'), text('tag', 'latest'), json('spec')],
	},
	...['inspect', 'history', 'save'].map((action) => ({
		id: `image.${action}`,
		fields: [text('id')],
	})),
	{ id: 'image.remove', fields: [text('id'), check('force')], destructive: true },
	{ id: 'image.tag', fields: [text('id'), text('repo'), text('tag', 'latest')] },
	{ id: 'image.push', fields: [text('id'), text('auth')] },
	{
		id: 'network.create',
		fields: [json('spec', '{"Name":"nuci-network","Driver":"bridge","Internal":true}')],
	},
	{ id: 'network.inspect', fields: [text('id')] },
	{ id: 'network.remove', fields: [text('id')], destructive: true },
	{ id: 'network.connect', fields: [text('id'), text('container'), json('endpoint')] },
	{ id: 'network.disconnect', fields: [text('id'), text('container'), check('force')] },
	{ id: 'volume.create', fields: [json('spec', '{"Name":"nuci-volume","Driver":"local"}')] },
	{ id: 'volume.inspect', fields: [text('id')] },
	{ id: 'volume.remove', fields: [text('id'), check('force')], destructive: true },
	{ id: 'system.df', fields: [] },
	{ id: 'system.prune', fields: [text('kind', 'containers'), check('all')], destructive: true },
	{ id: 'system.auth', fields: [text('auth')] },
];
export function values(op: Operation): Record<string, string | boolean> {
	return Object.fromEntries(
		op.fields.map((f) => [f.key, f.type === 'check' ? false : (f.initial ?? '')]),
	);
}
export function parameters(
	op: Operation,
	model: Record<string, string | boolean>,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const f of op.fields) {
		const v = model[f.key];
		if (f.type === 'json') out[f.key] = JSON.parse(String(v));
		else if (f.type === 'number') out[f.key] = Number(v);
		else if (v !== '' && v !== undefined) out[f.key] = v;
	}
	if (op.id === 'system.prune') out.confirm = true;
	return out;
}
export const daemonFields = [
	['dockerd', 'globals', 'alt_config_file', 'path'],
	['dockerd', 'globals', 'data_root', 'path'],
	['dockerd', 'globals', 'log_level', 'text'],
	['dockerd', 'globals', 'log_driver', 'text'],
	['dockerd', 'globals', 'storage_driver', 'text'],
	['dockerd', 'globals', 'iptables', 'bool'],
	['dockerd', 'globals', 'ip6tables', 'bool'],
	['dockerd', 'globals', 'ipv6', 'optional_bool'],
	['dockerd', 'globals', 'bip', 'text'],
	['dockerd', 'globals', 'ip', 'text'],
	['dockerd', 'globals', 'fixed_cidr', 'text'],
	['dockerd', 'globals', 'fixed_cidr_v6', 'text'],
	['dockerd', 'globals', 'registry_mirrors', 'list'],
	['dockerd', 'globals', 'hosts', 'list'],
	['dockerd', 'globals', 'dns', 'list'],
	['dockerd', 'proxies', 'http_proxy', 'text'],
	['dockerd', 'proxies', 'https_proxy', 'text'],
	['dockerd', 'proxies', 'no_proxy', 'text'],
	['nuci_docker', 'main', 'socket', 'path'],
	['nuci_docker', 'main', 'api_version', 'text'],
	['nuci_docker', 'main', 'ps_flags', 'text'],
] as const;
