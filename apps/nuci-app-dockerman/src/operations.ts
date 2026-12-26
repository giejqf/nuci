// SPDX-License-Identifier: Apache-2.0
// What the page can ask of the Engine: the form of every operation and the
// request made from it. The router checks each request again (docker-spec.uc).
import type { Validator } from '@nuci/ui';
import type { Json, Resource } from './api';

export type Value = string | string[] | boolean;
export type Model = Record<string, Value>;
export type Kind = 'container' | 'image' | 'network' | 'volume';
type JsonObject = { [key: string]: Json };

export interface Input {
	key: string;
	/** `words` is a command line, `image` to `profile` choose from the inventory. */
	type:
		| 'text'
		| 'words'
		| 'list'
		| 'json'
		| 'check'
		| 'select'
		| 'image'
		| 'network'
		| 'container'
		| 'profile';
	initial?: Value;
	options?: string[];
	required?: boolean;
	/** Has a description, `dockerman.help.<key>`, or one of its own. */
	help?: boolean | string;
	placeholder?: string;
	validate?: Validator;
	/** One of @nuci/ui's validators. */
	check?: 'ipv4' | 'cidr4';
}

export interface Operation {
	id: string;
	fields: Input[];
	upload?: boolean;
	/** Ends or deletes something: confirmed in the dialog. */
	destructive?: boolean;
	/** `now` runs without a dialog, `view` runs when its dialog opens. */
	run?: 'now' | 'view';
}

const pattern =
	(regex: RegExp, message: string): Validator =>
	(v) =>
		v === '' || regex.test(v) ? null : message;
const resourceName = pattern(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/, 'dockerman.invalid.name');
const imageRef = pattern(
	/^(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9][A-Za-z0-9_./:@-]{0,254}$/,
	'dockerman.invalid.image',
);
const tagName = pattern(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/, 'dockerman.invalid.tag');
const userName = pattern(/^[A-Za-z0-9_.:-]{1,64}$/, 'dockerman.invalid.user');
const containerPath = pattern(/^(?!.*\/\.\.(\/|$))\/.{0,511}$/, 'dockerman.invalid.path');
const relativePath = pattern(/^(?!\/)(?!.*(^|\/)\.\.(\/|$)).{1,511}$/, 'dockerman.invalid.path');
const assignment = pattern(/^[A-Za-z_][^=\s]*=.*$/, 'dockerman.invalid.assignment');
const megabytes = pattern(/^([6-9]|[1-9]\d{1,6})$/, 'dockerman.invalid.memory');
const cpus = pattern(/^(?!0+(\.0*)?$)\d{1,3}(\.\d{1,2})?$/, 'dockerman.invalid.cpus');
const count = pattern(/^[1-9]\d{0,6}$/, 'dockerman.invalid.count');
const bind = pattern(
	/^(\/[^:]*|[A-Za-z0-9][A-Za-z0-9_.-]*):\/[^:]+(:(ro|rw))?$/,
	'dockerman.invalid.bind',
);
const publish: Validator = (v) => (v === '' || parsePort(v) ? null : 'dockerman.invalid.publish');
const command: Validator = (v) =>
	v.trim() === '' || splitCommand(v)?.length ? null : 'dockerman.invalid.command';
const jsonObject: Validator = (v) => (parseObject(v) ? null : 'dockerman.invalid.json');

/** "[address:]port:containerPort[/protocol]", as in `docker run --publish`. */
export function parsePort(v: string) {
	const m =
		/^(?:(\d+(?:\.\d+){3}|\[[0-9A-Fa-f:]+\]):)?(\d{1,5}):(\d{1,5})(?:\/(tcp|udp|sctp))?$/.exec(
			v,
		);
	const valid = (n: string) => Number(n) >= 1 && Number(n) <= 65535;
	if (!m || !valid(m[2]!) || !valid(m[3]!)) return null;
	return { ip: m[1]?.replace(/[[\]]/g, ''), host: m[2]!, key: `${m[3]}/${m[4] ?? 'tcp'}` };
}

/** Splits a command line at spaces; quotes and backslashes keep them. No shell is involved. */
export function splitCommand(line: string): string[] | null {
	const words: string[] = [];
	let word: string | null = null;
	let quote = '';
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]!;
		if (quote) {
			if (ch === quote) quote = '';
			else if (ch === '\\' && quote === '"' && /["\\]/.test(line[i + 1] ?? ''))
				word += line[++i]!;
			else word += ch;
		} else if (ch === '"' || ch === "'") {
			quote = ch;
			word ??= '';
		} else if (ch === '\\') {
			if (++i >= line.length) return null;
			word = (word ?? '') + line[i];
		} else if (/\s/.test(ch)) {
			if (word !== null) words.push(word);
			word = null;
		} else word = (word ?? '') + ch;
	}
	if (quote) return null;
	if (word !== null) words.push(word);
	return words;
}

function parseObject(v: string): JsonObject | null {
	if (v.trim() === '') return {};
	try {
		const out: unknown = JSON.parse(v);
		return out && typeof out === 'object' && !Array.isArray(out) ? (out as JsonObject) : null;
	} catch {
		return null;
	}
}

const text = (key: string, more: Partial<Input> = {}): Input => ({ key, type: 'text', ...more });
const check = (key: string, more: Partial<Input> = {}): Input => ({ key, type: 'check', ...more });
const extra: Input = { key: 'extra', type: 'json', help: true, validate: jsonObject };
const profile: Input = { key: 'auth', type: 'profile' };
const restart = (options: string[]): Input => ({ key: 'restart', type: 'select', options });
const repository = [
	text('repo', { required: true, validate: imageRef, placeholder: 'example/app' }),
	text('tag', { initial: 'latest', required: true, validate: tagName }),
];
const limits = [
	text('memory', { validate: megabytes }),
	text('cpus', { validate: cpus, placeholder: '1.5' }),
	text('pids', { validate: count }),
];
const run = (value: 'now' | 'view', kind: Kind, ...names: string[]): Operation[] =>
	names.map((name) => ({ id: `${kind}.${name}`, fields: [], run: value }));

export const operations: Operation[] = [
	{
		id: 'container.create',
		fields: [
			{ key: 'image', type: 'image', required: true, help: true },
			text('name', { validate: resourceName }),
			{ key: 'command', type: 'words', help: true, validate: command },
			{ key: 'network', type: 'network', initial: 'bridge' },
			restart(['no', 'unless-stopped', 'always', 'on-failure']),
			{ key: 'publish', type: 'list', help: true, placeholder: '8080:80', validate: publish },
			{ key: 'binds', type: 'list', help: true, placeholder: 'data:/data', validate: bind },
			{ key: 'env', type: 'list', placeholder: 'TZ=UTC', validate: assignment },
			...limits,
			extra,
			check('start', { initial: true }),
		],
	},
	...run('now', 'container', 'start', 'stop', 'restart', 'pause', 'unpause'),
	...run('view', 'container', 'logs', 'stats', 'top', 'changes', 'inspect'),
	{ id: 'container.kill', fields: [], destructive: true },
	{ id: 'container.rename', fields: [text('name', { required: true, validate: resourceName })] },
	{
		id: 'container.update',
		fields: [...limits, restart(['', 'no', 'unless-stopped', 'always', 'on-failure']), extra],
	},
	{
		id: 'container.exec',
		fields: [
			{ key: 'command', type: 'words', required: true, help: true, validate: command },
			text('user', { validate: userName }),
		],
	},
	{
		id: 'container.console',
		fields: [
			{
				key: 'command',
				type: 'words',
				initial: '/bin/sh',
				required: true,
				validate: command,
			},
			text('user', { validate: userName }),
		],
	},
	{
		id: 'container.archive_get',
		fields: [text('path', { required: true, validate: containerPath, placeholder: '/data' })],
	},
	{
		id: 'container.archive_put',
		fields: [text('path', { required: true, validate: containerPath, placeholder: '/data' })],
		upload: true,
	},
	...run('view', 'container', 'export'),
	{ id: 'image.commit', fields: repository },
	{
		id: 'container.remove',
		fields: [check('force', { help: true }), check('volumes')],
		destructive: true,
	},
	{
		id: 'image.pull',
		fields: [
			text('image', {
				required: true,
				help: 'pull',
				placeholder: 'alpine:latest',
				validate: imageRef,
			}),
			profile,
		],
	},
	{
		id: 'image.build',
		fields: [
			text('tag', { required: true, placeholder: 'example/app:latest', validate: imageRef }),
			text('dockerfile', { initial: 'Dockerfile', required: true, validate: relativePath }),
			{ key: 'buildargs', type: 'list', placeholder: 'VERSION=1.0', validate: assignment },
			profile,
			check('nocache'),
		],
		upload: true,
	},
	{ id: 'image.load', fields: [], upload: true },
	{ id: 'image.import', fields: repository, upload: true },
	...run('view', 'image', 'inspect', 'history', 'save'),
	{ id: 'image.tag', fields: repository },
	{ id: 'image.push', fields: [profile] },
	{ id: 'image.remove', fields: [check('force')], destructive: true },
	{
		id: 'network.create',
		fields: [
			text('name', { required: true, validate: resourceName }),
			{
				key: 'driver',
				type: 'select',
				initial: 'bridge',
				options: ['bridge', 'macvlan', 'ipvlan'],
			},
			text('subnet', { check: 'cidr4', placeholder: '172.30.0.0/24' }),
			text('gateway', { check: 'ipv4', placeholder: '172.30.0.1' }),
			extra,
			check('internal', { help: true }),
			check('ipv6'),
		],
	},
	...run('view', 'network', 'inspect'),
	{
		id: 'network.connect',
		fields: [
			{ key: 'container', type: 'container', required: true },
			text('address', { check: 'ipv4' }),
		],
	},
	{
		id: 'network.disconnect',
		fields: [{ key: 'container', type: 'container', required: true }, check('force')],
	},
	{ id: 'network.remove', fields: [], destructive: true },
	{
		id: 'volume.create',
		fields: [
			text('name', { required: true, validate: resourceName }),
			text('driver', { initial: 'local', required: true, validate: resourceName }),
			extra,
		],
	},
	...run('view', 'volume', 'inspect'),
	{ id: 'volume.remove', fields: [check('force')], destructive: true },
	{ id: 'system.df', fields: [], run: 'view' },
	{
		id: 'system.prune',
		fields: [
			{
				key: 'kind',
				type: 'select',
				initial: 'containers',
				options: ['containers', 'images', 'networks', 'volumes', 'build'],
			},
			check('all', { help: true }),
		],
		destructive: true,
	},
	{ id: 'system.auth', fields: [], run: 'now' },
];

/** The operations offered for one container, image, network or volume. */
export function resourceOperations(kind: Kind, row: Resource): Operation[] {
	const wanted = (id: string) => {
		const [group, name] = id.split('.');
		if (kind === 'container' && id === 'image.commit') return true;
		if (
			group !== kind ||
			['create', 'commit', 'pull', 'build', 'load', 'import'].includes(name!)
		)
			return false;
		if (kind === 'network' && builtin(row)) return name === 'inspect';
		if (kind !== 'container') return true;
		const live = row.state === 'running' || row.state === 'restarting';
		const paused = row.state === 'paused';
		if (['stats', 'top', 'exec', 'console', 'pause'].includes(name!)) return live;
		if (['stop', 'kill'].includes(name!)) return live || paused;
		if (name === 'unpause') return paused;
		if (name === 'start') return !live && !paused;
		return true;
	};
	return operations.filter((op) => wanted(op.id));
}

/** Docker's own networks cannot be removed or joined from here. */
export const builtin = (row: Resource) => ['bridge', 'host', 'none'].includes(row.name ?? '');

export function values(op: Operation): Model {
	const empty = (f: Input): Value =>
		f.type === 'check' ? false : f.type === 'list' ? [] : (f.options?.[0] ?? '');
	return Object.fromEntries(op.fields.map((f) => [f.key, f.initial ?? empty(f)]));
}

/** Engine options from the JSON field, with the filled-in fields on top. */
function containerSpec(m: Model, create: boolean): JsonObject {
	const spec = parseObject(String(m.extra ?? '')) ?? {};
	const host = create ? { ...((spec.HostConfig as JsonObject | undefined) ?? {}) } : spec;
	if (m.memory) {
		host.Memory = Number(m.memory) * 1048576;
		host.MemorySwap = host.Memory * 2;
	}
	if (m.cpus) host.NanoCpus = Math.round(Number(m.cpus) * 1e9);
	if (m.pids) host.PidsLimit = Number(m.pids);
	if (m.restart && !(create && m.restart === 'no'))
		host.RestartPolicy = { Name: String(m.restart) };
	if (!create) return host;
	if (m.network) host.NetworkMode = String(m.network);
	const binds = m.binds as string[];
	if (binds.length) host.Binds = [...((host.Binds as string[] | null) ?? []), ...binds];
	const ports = (m.publish as string[]).map((v) => parsePort(v)!);
	if (ports.length) {
		const bindings = { ...(host.PortBindings as Record<string, Json[]> | null) };
		for (const p of ports)
			bindings[p.key] = [
				...(bindings[p.key] ?? []),
				{ HostIp: p.ip ?? '', HostPort: p.host },
			];
		host.PortBindings = bindings;
		spec.ExposedPorts = {
			...(spec.ExposedPorts as JsonObject | null),
			...Object.fromEntries(ports.map((p) => [p.key, {}])),
		};
	}
	spec.Image = String(m.image);
	if (m.command) spec.Cmd = splitCommand(String(m.command));
	const env = m.env as string[];
	if (env.length) spec.Env = [...((spec.Env as string[] | null) ?? []), ...env];
	return { ...spec, HostConfig: host };
}

/** The parameters `nuci.docker request` takes for a filled-in form. */
export function parameters(op: Operation, m: Model, id?: string): Record<string, unknown> {
	const s = (key: string) => String(m[key] ?? '');
	const optional = (key: string) => (s(key) ? { [key]: s(key) } : {});
	switch (op.id) {
		case 'container.create':
			return { ...optional('name'), spec: containerSpec(m, true) };
		case 'container.update':
			return { id, spec: containerSpec(m, false) };
		case 'container.exec':
		case 'container.console':
			return { id, command: splitCommand(s('command')), ...optional('user') };
		case 'image.commit':
			return { container: id, repo: s('repo'), tag: s('tag') };
		case 'image.build':
			return {
				tag: s('tag'),
				dockerfile: s('dockerfile'),
				nocache: !!m.nocache,
				buildargs: Object.fromEntries(
					(m.buildargs as string[]).map((v) => [
						v.slice(0, v.indexOf('=')),
						v.slice(v.indexOf('=') + 1),
					]),
				),
				...optional('auth'),
			};
		case 'network.create': {
			const pool = {
				...(s('subnet') ? { Subnet: s('subnet') } : {}),
				...(s('gateway') ? { Gateway: s('gateway') } : {}),
			};
			return {
				spec: {
					...parseObject(s('extra')),
					Name: s('name'),
					Driver: s('driver'),
					...(m.internal ? { Internal: true } : {}),
					...(m.ipv6 ? { EnableIPv6: true } : {}),
					...(Object.keys(pool).length ? { IPAM: { Config: [pool] } } : {}),
				},
			};
		}
		case 'network.connect':
			return {
				id,
				container: s('container'),
				...(s('address')
					? { endpoint: { IPAMConfig: { IPv4Address: s('address') } } }
					: {}),
			};
		case 'volume.create':
			return { spec: { ...parseObject(s('extra')), Name: s('name'), Driver: s('driver') } };
		case 'system.prune':
			return { kind: s('kind'), all: !!m.all, confirm: true };
	}
	const out: Record<string, unknown> = id ? { id } : {};
	for (const f of op.fields)
		if (f.type === 'check') out[f.key] = !!m[f.key];
		else if (m[f.key] !== '') out[f.key] = m[f.key];
	return out;
}

/** The form for a copy of a container, from `container.inspect`. */
type PortBinding = { HostIp?: string; HostPort?: string };

function divide(list: unknown, fits: (v: string) => boolean) {
	const all = (Array.isArray(list) ? list : []).map(String);
	return { fits: all.filter(fits), rest: all.filter((v) => !fits(v)) };
}

export function duplicate(row: Resource, data: Json | undefined): Model | null {
	const detail = data as { Config?: JsonObject; HostConfig?: JsonObject } | undefined;
	if (!detail?.Config || !detail.HostConfig) return null;
	const { Image, Hostname, Env, ...config } = detail.Config;
	const { NetworkMode, RestartPolicy, Binds, PortBindings, ...host } = detail.HostConfig;
	// Docker names a container's host after its own ID unless told otherwise.
	const hostname = Hostname && !row.id.startsWith(String(Hostname)) ? { Hostname } : {};
	const env = divide(Env, (v) => !v.includes('\n') && !assignment(v));
	const binds = divide(Binds, (v) => !bind(v));
	const publish = divide(
		Object.entries((PortBindings ?? {}) as Record<string, PortBinding[] | null>).flatMap(
			([key, list]) =>
				(list ?? []).map(({ HostIp, HostPort }) => {
					const ip = HostIp?.includes(':') ? `[${HostIp}]` : HostIp;
					return `${ip ? ip + ':' : ''}${HostPort ?? ''}:${key.replace('/tcp', '')}`;
				}),
		),
		(v) => parsePort(v) !== null,
	);
	const limits: Model = {};
	const memory = Number(host.Memory ?? 0) / 1048576;
	if (memory >= 1 && Number.isInteger(memory) && host.MemorySwap === memory * 2097152) {
		limits.memory = String(memory);
		delete host.Memory;
		delete host.MemorySwap;
	}
	if (Number(host.NanoCpus) > 0) {
		limits.cpus = String(Number(host.NanoCpus) / 1e9);
		delete host.NanoCpus;
	}
	if (Number(host.PidsLimit) > 0) {
		limits.pids = String(host.PidsLimit);
		delete host.PidsLimit;
	}
	const rest = {
		...config,
		...hostname,
		...(env.rest.length && { Env: env.rest }),
		HostConfig: {
			...host,
			...(binds.rest.length && { Binds: binds.rest }),
			// Ports without a fixed number on the router have no field.
			...(publish.rest.length && { PortBindings }),
		},
	};
	return {
		...values(operations.find((op) => op.id === 'container.create')!),
		...limits,
		name: `${row.name ?? 'container'}-copy`,
		image: String(Image),
		network: NetworkMode === 'default' ? 'bridge' : String(NetworkMode ?? 'bridge'),
		restart: String((RestartPolicy as JsonObject | undefined)?.Name || 'no'),
		env: env.fits,
		binds: binds.fits,
		publish: publish.rest.length ? [] : publish.fits,
		// Null and '' stand for the Engine's defaults.
		extra: JSON.stringify(rest, (_, v) => (v === null || v === '' ? undefined : v), 2),
	};
}
