// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await vi.importActual('../../../packages/ui/src/validators.ts'),
}));
import * as v from './validate';

const good = (rule: (s: string) => string | null, ...values: string[]) =>
	values.forEach((s) => expect(rule(s), s).toBeNull());
const bad = (rule: (s: string) => string | null, ...values: string[]) =>
	values.forEach((s) => expect(rule(s), s).not.toBeNull());

describe('mosquitto validation', () => {
	it('accepts broker addresses with and without a port', () => {
		good(
			v.address,
			'broker.example.org:8883',
			'[::1]:1883',
			'[fe80::1]',
			'fe80::1',
			'10.0.0.1',
		);
		bad(v.address, '', '127.0.0.1:70000', 'broker:', 'a b', '[broker]:1883', '::1]:1883');
		good(v.host, '', '::', '127.0.0.1', 'lan.example');
		bad(v.host, 'bad host', '-x', 'a\nb');
	});

	it('accepts bridge topic rules', () => {
		good(v.topic, 'sensors/#', 'sensors/# both 1 local/ remote/', '# in 0');
		bad(v.topic, '', 'sensors/# invalid 1', 'sensors/# out 3', 'a out 1 b c d');
	});

	it('keeps paths absolute and names simple', () => {
		good(v.path, '', '/etc/mosquitto/ca.pem');
		bad(v.path, 'relative.pem', '/etc/../shadow', '/tmp/a b', '/tmp/a\nuser root');
		good(v.directory, '/tmp/mosquitto/');
		bad(v.directory, '/tmp/mosquitto', '/tmp/../etc/');
		good(v.filename, 'mosquitto.db');
		bad(v.filename, '../mosquitto.db', '..');
	});

	it('checks durations, tokens and secrets', () => {
		good(v.duration, '6h', '2w');
		bad(v.duration, '10x', '0h');
		good(v.psk, '', '0123abcd');
		bad(v.psk, '123', 'zzzz');
		good(v.password, 'a b $c');
		bad(v.password, 'a\nb');
		bad(v.token, 'a b', 'a;b');
		good(v.ciphers, 'ECDHE+AESGCM:!aNULL');
	});

	it('wants unique bridge names, a topic, and identity and PSK together', () => {
		good(v.connection(['uplink']), 'edge');
		expect(v.connection(['uplink'])('uplink')).toBe('mosquitto.duplicate_connection');
		bad(v.connection([]), '', 'a b');
		expect(v.incomplete([], '', '')).toBe('mosquitto.err_no_topic');
		expect(v.incomplete(['#'], 'edge', '')).toBe('mosquitto.err_psk_pair');
		expect(v.incomplete(['#'], '', '0123abcd')).toBe('mosquitto.err_psk_pair');
		expect(v.incomplete(['#'], 'edge', '0123abcd')).toBeNull();
	});
});
