// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { UciModel, type UciApi } from '../../../packages/uci/src/model';
import { Terminal, terminalKey } from './terminal';
import { operations, parameters, values } from './operations';
import { prepareDocker } from './prepare';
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
test('operation form preserves structured Engine API options and omits empty optional fields', () => {
	const op = operations.find((o) => o.id === 'container.create')!,
		v = values(op);
	v.spec = '{"Image":"local:test","Env":["LITERAL=$(value)"],"HostConfig":{"Memory":16777216}}';
	expect(parameters(op, v)).toEqual({
		spec: { Image: 'local:test', Env: ['LITERAL=$(value)'], HostConfig: { Memory: 16777216 } },
	});
	expect(() => parameters(op, { spec: 'bad' })).toThrow();
	expect(new Set(operations.map((o) => o.id)).size).toBe(operations.length);
	const bytes = Uint8Array.from([0, 1, 127, 128, 255]);
	expect(decodeBytes(encodeBytes(bytes))).toEqual(bytes);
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
	expect(prepareDocker(uci, () => true)).toBeNull();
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
