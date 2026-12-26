// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { UciModel, type UciApi } from '../../../packages/uci/src/model';
import { Terminal, terminalKey } from './terminal';
import {
	duplicate,
	operations,
	parameters,
	resourceOperations,
	splitCommand,
	values,
	type Model,
	type Operation,
} from './operations';
import { nameOf, portList } from './resources';
import { present } from './results';
import { networkPrepared, prepareDocker } from './prepare';
import { encodeBytes, decodeBytes } from './api';
test('terminal handles split ANSI sequences, editing, scrolling and literal HTML safely', () => {
	const tty = new Terminal();
	expect(tty.write('hello\rworld')).toBe('world');
	tty.write('\x1b[');
	expect(tty.write('2J\x1b[H<test>\x1b[31m!\x1b[0m')).toBe('<test>!');
	expect(tty.write('\rxy\x1b[K')).toBe('xy');
	expect(tty.write('\n'.repeat(30) + 'last').split('\n')).toHaveLength(24);
	expect(terminalKey({ key: 'c', ctrlKey: true, altKey: false, metaKey: false })).toBe('\x03');
	expect(terminalKey({ key: 'ArrowUp', ctrlKey: false, altKey: false, metaKey: false })).toBe(
		'\x1b[A',
	);
});
const form = (id: string, filled: Model = {}): [Operation, Model] => {
	const op = operations.find((o) => o.id === id)!;
	return [op, { ...values(op), ...filled }];
};
test('command lines split at spaces only outside quotes', () => {
	expect(splitCommand('  ls -l "/my data"  \'$(id)\' a\\ b "" ')).toEqual([
		'ls',
		'-l',
		'/my data',
		'$(id)',
		'a b',
		'',
	]);
	expect(splitCommand('say "unfinished')).toBeNull();
	expect(splitCommand('')).toEqual([]);
});
test('a container is made from its fields, on top of further Engine options', () => {
	expect(
		parameters(
			...form('container.create', {
				image: 'local:test',
				name: 'web',
				command: 'httpd -f',
				env: ['LITERAL=$(value)'],
				memory: '16',
				cpus: '1.5',
				publish: ['8080:80', '127.0.0.1:53:53/udp'],
				binds: ['data:/data:ro'],
				restart: 'unless-stopped',
				extra: '{"Labels":{"a":"b"},"Env":["A=1"],"HostConfig":{"Memory":1,"Privileged":false}}',
			}),
		),
	).toEqual({
		name: 'web',
		spec: {
			Image: 'local:test',
			Cmd: ['httpd', '-f'],
			Labels: { a: 'b' },
			Env: ['A=1', 'LITERAL=$(value)'],
			ExposedPorts: { '80/tcp': {}, '53/udp': {} },
			HostConfig: {
				Privileged: false,
				Memory: 16777216,
				MemorySwap: 33554432,
				NanoCpus: 1500000000,
				NetworkMode: 'bridge',
				RestartPolicy: { Name: 'unless-stopped' },
				Binds: ['data:/data:ro'],
				PortBindings: {
					'80/tcp': [{ HostIp: '', HostPort: '8080' }],
					'53/udp': [{ HostIp: '127.0.0.1', HostPort: '53' }],
				},
			},
		},
	});
	expect(parameters(...form('container.create', { image: 'a' }))).toEqual({
		spec: { Image: 'a', HostConfig: { NetworkMode: 'bridge' } },
	});
	expect(new Set(operations.map((o) => o.id)).size).toBe(operations.length);
});
test('limits, networks, builds and pruning send only what was filled in', () => {
	expect(parameters(...form('container.update', { pids: '40' }), 'abc')).toEqual({
		id: 'abc',
		spec: { PidsLimit: 40 },
	});
	expect(parameters(...form('network.create', { name: 'lan', subnet: '198.18.0.0/24' }))).toEqual(
		{
			spec: {
				Name: 'lan',
				Driver: 'bridge',
				IPAM: { Config: [{ Subnet: '198.18.0.0/24' }] },
			},
		},
	);
	expect(parameters(...form('image.build', { tag: 'a:b', buildargs: ['V=1=2'] }))).toMatchObject({
		dockerfile: 'Dockerfile',
		buildargs: { V: '1=2' },
		nocache: false,
	});
	expect(parameters(...form('image.pull', { image: 'alpine' }))).toEqual({ image: 'alpine' });
	expect(parameters(...form('system.prune'))).toEqual({
		kind: 'containers',
		all: false,
		confirm: true,
	});
});
test('a duplicate keeps the options of the original except its identity', () => {
	const id = 'abcdef0123456789';
	const copy = duplicate(
		{ id, name: 'web' },
		{
			Config: {
				Image: 'local:test',
				Hostname: 'abcdef012345',
				Domainname: '',
				Env: ['A=1', 'B=two\nlines'],
				Entrypoint: null,
				ExposedPorts: { '80/tcp': {}, '53/udp': {} },
			},
			HostConfig: {
				NetworkMode: 'default',
				RestartPolicy: { Name: '' },
				Binds: ['data:/data:ro', '/srv:/srv:rw,z'],
				PortBindings: {
					'80/tcp': [{ HostIp: '', HostPort: '8088' }],
					'53/udp': [{ HostIp: '::1', HostPort: '5353' }],
				},
				Memory: 32 * 1048576,
				MemorySwap: 64 * 1048576,
				NanoCpus: 500000000,
				PidsLimit: 20,
				Privileged: false,
			},
		},
	)!;
	expect(copy).toMatchObject({
		name: 'web-copy',
		image: 'local:test',
		network: 'bridge',
		restart: 'no',
		env: ['A=1'],
		binds: ['data:/data:ro'],
		publish: ['8088:80', '[::1]:5353:53/udp'],
		memory: '32',
		cpus: '0.5',
		pids: '20',
	});
	expect(JSON.parse(String(copy.extra))).toEqual({
		Env: ['B=two\nlines'],
		ExposedPorts: { '80/tcp': {}, '53/udp': {} },
		HostConfig: { Binds: ['/srv:/srv:rw,z'], Privileged: false },
	});
	// The form gives back what the original was created with.
	const create = operations.find((op) => op.id === 'container.create')!;
	expect(parameters(create, copy).spec).toMatchObject({
		Env: ['B=two\nlines', 'A=1'],
		HostConfig: {
			Binds: ['/srv:/srv:rw,z', 'data:/data:ro'],
			PortBindings: {
				'80/tcp': [{ HostIp: '', HostPort: '8088' }],
				'53/udp': [{ HostIp: '::1', HostPort: '5353' }],
			},
			Memory: 32 * 1048576,
			MemorySwap: 64 * 1048576,
			NanoCpus: 500000000,
			PidsLimit: 20,
		},
	});
	// A port the Engine picks itself, and a limit below one MiB of precision.
	const odd = duplicate(
		{ id, name: 'web' },
		{
			Config: { Image: 'local:test' },
			HostConfig: { PortBindings: { '80/tcp': [{ HostIp: '', HostPort: '' }] }, Memory: 7 },
		},
	)!;
	expect(odd).toMatchObject({ publish: [], memory: '' });
	expect(JSON.parse(String(odd.extra)).HostConfig).toEqual({
		PortBindings: { '80/tcp': [{}] },
		Memory: 7,
	});
	expect(duplicate({ id }, null)).toBeNull();
});
test('invalid values are refused in the form', () => {
	const error = (id: string, key: string, value: string) =>
		operations.find((o) => o.id === id)!.fields.find((f) => f.key === key)!.validate!(value);
	const cases: [string, string, string[], string[]][] = [
		['container.create', 'publish', ['80:80', '[::1]:1:2/udp'], ['80', '0:80', '1:70000']],
		['container.create', 'binds', ['a:/b', '/a:/b:ro'], ['a', 'a:b', '/a:/b:rx']],
		['container.create', 'env', ['A=', 'A_B=c d'], ['A', '=1']],
		['container.create', 'memory', ['6', '512'], ['5', '1.5', '-1']],
		['container.create', 'cpus', ['0.5', '2'], ['0', '0.0', 'two']],
		['container.create', 'extra', ['', '{}'], ['[]', '{', '1']],
		['container.rename', 'name', ['a-1'], ['-a', 'a b', 'a/b']],
		['container.exec', 'command', ['ls'], ['"ls']],
		['container.archive_get', 'path', ['/', '/a/..b'], ['a', '/..', '/a/../b']],
		['image.pull', 'image', ['a/b:1', 'r.example:5000/a@sha256:00'], ['a b', '../a', '-a']],
		['image.build', 'dockerfile', ['a/Dockerfile'], ['/a', '../a']],
	];
	for (const [id, key, good, bad] of cases) {
		for (const value of good) expect(error(id, key, value), `${key} ${value}`).toBeNull();
		for (const value of bad) expect(error(id, key, value), `${key} ${value}`).toBeTruthy();
	}
});
test('only fitting operations are offered for a resource', () => {
	const ids = (state: string) =>
		resourceOperations('container', { id: 'a', state }).map((o) => o.id.split('.')[1]);
	expect(ids('running')).toEqual(expect.arrayContaining(['stop', 'pause', 'console', 'kill']));
	expect(ids('running')).not.toContain('start');
	expect(ids('paused')).toEqual(expect.arrayContaining(['unpause', 'stop']));
	expect(ids('exited')).toContain('start');
	expect(ids('exited')).not.toContain('exec');
	expect(resourceOperations('network', { id: 'a', name: 'bridge' })).toHaveLength(1);
});
test('Engine answers become figures and tables', () => {
	expect(
		present('container.stats', {
			memory_stats: { usage: 300, limit: 1000, stats: { inactive_file: 100 } },
			cpu_stats: { cpu_usage: { total_usage: 2e9 } },
			networks: { eth0: { rx_bytes: 5, tx_bytes: 6 }, eth1: { rx_bytes: 1, tx_bytes: 1 } },
			blkio_stats: { io_service_bytes_recursive: null },
		}),
	).toMatchObject({
		rows: [
			{ key: 'memory', value: 200, of: 1000 },
			{ key: 'cpu_time', value: 2 },
			{ key: 'processes', value: 0 },
			{ key: 'received', value: 6 },
			{ key: 'sent', value: 7 },
			{ key: 'read', value: 0 },
			{ key: 'written', value: 0 },
		],
	});
	expect(
		present('system.df', {
			LayersSize: 50,
			Images: [{ Size: 30 }, { Size: 40 }],
			VolumeUsage: { Items: [{ UsageData: { Size: 7 } }, { UsageData: { Size: -1 } }] },
		}),
	).toMatchObject({
		rows: [
			{ kind: 'images', count: 2, size: 50 },
			{ kind: 'containers', count: 0, size: 0 },
			{ kind: 'volumes', count: 2, size: 7 },
			{ kind: 'build', count: 0 },
		],
	});
	expect(present('container.exec', { output_b64: btoa('<b>') })).toEqual({
		kind: 'text',
		text: '<b>',
	});
	expect(present('container.rename', null)).toBeNull();
	const bytes = Uint8Array.from([0, 1, 127, 128, 255]);
	expect(decodeBytes(encodeBytes(bytes))).toEqual(bytes);
});
test('ports and names are shortened for the tables', () => {
	const port = { private: 80, protocol: 'tcp' };
	expect(
		portList([
			{ ...port, public: 8080, ip: '0.0.0.0' },
			{ ...port, public: 8080, ip: '::' },
			{ ...port, public: 81, ip: '127.0.0.1' },
			{ ...port, private: 53 },
		]),
	).toEqual(['8080 → 80/tcp', '127.0.0.1:81 → 80/tcp', '53/tcp']);
	expect(nameOf({ id: 'sha256:0123456789abcdef', tags: ['<none>:<none>'] })).toBe('0123456789ab');
});
async function model() {
	const api: UciApi = {
		getAll: async () => ({}),
		changes: async () => ({}),
		set: vi.fn(async () => {}),
		add: vi.fn(async () => ''),
		delete: vi.fn(async () => {}),
		order: vi.fn(async () => {}),
		revert: vi.fn(async () => {}),
		apply: vi.fn(async () => {}),
		confirm: vi.fn(async () => {}),
	};
	const uci = new UciModel(api);
	await uci.load('network', 'firewall');
	return { uci, api };
}
test('Docker bridge and firewall preparation is staged and idempotent without RPC writes', async () => {
	const { uci, api } = await model();
	expect(networkPrepared(uci)).toBe(false);
	expect(prepareDocker(uci, () => true)).toBeNull();
	expect(networkPrepared(uci)).toBe(true);
	expect(prepareDocker(uci, () => true)).toBeNull();
	expect(uci.sections('network', 'device')).toHaveLength(1);
	expect(uci.get('network', 'docker', 'device')).toBe('docker0');
	expect(uci.get('firewall', 'docker', 'network')).toEqual(['docker']);
	expect(api.add).not.toHaveBeenCalled();
	expect(api.set).not.toHaveBeenCalled();
});
test('network permission or configuration conflicts leave all staged configuration untouched', async () => {
	const { uci } = await model();
	expect(prepareDocker(uci, () => false)).toBe('dockerman.prepare_denied');
	expect(uci.sections('network')).toHaveLength(0);
	uci.add('network', 'interface', 'docker', { device: 'br-lan', proto: 'static' });
	expect(prepareDocker(uci, () => true)).toBe('dockerman.conflict');
	expect(uci.sections('firewall')).toHaveLength(0);
	expect(uci.sections('network', 'device')).toHaveLength(0);
});
