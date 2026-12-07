// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	addressOk,
	durationOk,
	filenameOk,
	pathOk,
	pskOk,
	topicOk,
	validateBridge,
	validateListener,
	type BridgeDraft,
	type ListenerDraft,
} from './validate';

const emptyListener: ListenerDraft = {
	bind_address: '',
	port: '1883',
	protocol: '',
	http_dir: '',
	use_username_as_clientid: '',
	cafile: '',
	capath: '',
	certfile: '',
	keyfile: '',
	tls_version: '',
	require_certificate: '',
	use_identity_as_username: '',
	crlfile: '',
	ciphers: '',
	psk_hint: '',
};

const emptyBridge: BridgeDraft = {
	connection: 'uplink',
	address: '127.0.0.1:1884',
	topics: ['power/# out 2'],
	cleansession: '',
	notifications: '',
	notification_topic: '',
	notifications_local_only: '',
	remote_clientid: '',
	local_clientid: '',
	keepalive_interval: '',
	start_type: '',
	restart_timeout: '',
	idle_timeout: '',
	threshold: '',
	try_private: '',
	remote_username: '',
	remote_password: '',
	identity: '',
	psk: '',
	tls_version: '',
	cafile: '',
	capath: '',
	certfile: '',
	keyfile: '',
};

describe('mosquitto validation', () => {
	it('validates addresses, topics, paths, durations and PSKs', () => {
		expect(addressOk('broker.example.org:8883')).toBe(true);
		expect(addressOk('[::1]:1883')).toBe(true);
		expect(addressOk('127.0.0.1:70000')).toBe(false);
		expect(topicOk('sensors/# both 1 local/ remote/')).toBe(true);
		expect(topicOk('sensors/# invalid 1')).toBe(false);
		expect(pathOk('/tmp/mosquitto/', true)).toBe(true);
		expect(pathOk('/tmp/mosquitto', true)).toBe(false);
		expect(pathOk('/etc/../shadow', false)).toBe(false);
		expect(filenameOk('mosquitto.db')).toBe(true);
		expect(filenameOk('../mosquitto.db')).toBe(false);
		expect(durationOk('6h')).toBe(true);
		expect(durationOk('10x')).toBe(false);
		expect(pskOk('0123abcd')).toBe(true);
		expect(pskOk('123')).toBe(false);
	});

	it('validates listeners and bridges including duplicate names', () => {
		expect(validateListener(emptyListener)).toBeNull();
		expect(validateListener({ ...emptyListener, port: '' })).toBe('port');
		expect(validateListener({ ...emptyListener, bind_address: 'bad host' })).toBe(
			'bind_address',
		);
		expect(validateListener({ ...emptyListener, cafile: 'relative.pem' })).toBe('cafile');

		expect(validateBridge(emptyBridge, [])).toBeNull();
		expect(validateBridge(emptyBridge, ['uplink'])).toBe('connection_duplicate');
		expect(validateBridge({ ...emptyBridge, topics: [] }, [])).toBe('topic');
		expect(validateBridge({ ...emptyBridge, psk: 'zzzz' }, [])).toBe('psk');
		expect(validateBridge({ ...emptyBridge, psk: '0123abcd' }, [])).toBe('identity');
		expect(
			validateBridge({ ...emptyBridge, identity: 'edge', psk: '0123abcd' }, []),
		).toBeNull();
		expect(validateBridge({ ...emptyBridge, remote_password: 'a\nb' }, [])).toBe(
			'remote_password',
		);
	});
});
