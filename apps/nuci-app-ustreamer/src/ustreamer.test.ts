// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { UciSection } from '@nuci/app-sdk';
import type { UstreamerStatus } from './api';
import {
	cameraState,
	control,
	deviceNode,
	fileMode,
	freePort,
	instanceId,
	resolution,
	sinkName,
	streamUrl,
} from './ustreamer';

const cam = (values: Record<string, string>) =>
	({ '.name': 'video0', '.type': 'ustreamer', ...values }) as unknown as UciSection;

describe('ustreamer helpers', () => {
	it('accepts what ustreamer 6.52 accepts', () => {
		for (const v of ['', '160x120', '1920x1080', '15360x8640'])
			expect(resolution(v), v).toBeNull();
		for (const v of ['640', '64x64', '160x100', '15361x480', '640x480 '])
			expect(resolution(v), v).not.toBeNull();
		for (const v of ['', '-5', '0', 'default', 'auto']) expect(control(true)(v), v).toBeNull();
		for (const v of ['auto', 'x', '1.5']) expect(control(false)(v), v).not.toBeNull();
		expect(fileMode('660')).toBeNull();
		expect(fileMode('999')).not.toBeNull();
		expect(deviceNode('/dev/v4l/by-id/cam')).toBeNull();
		expect(deviceNode('video0')).not.toBeNull();
		expect(instanceId('front/door_1')).toBeNull();
		expect(instanceId('front:door')).not.toBeNull();
		expect(sinkName('jpeg')('kvmd::ustreamer.jpeg')).toBeNull();
		expect(sinkName('h264')('cam.jpeg')).toBe('app.ustreamer.invalid_sink_h264');
	});

	it('links to the stream unless only the router reaches it', () => {
		expect(streamUrl('192.168.1.1', cam({}))).toBe('http://192.168.1.1:8080/');
		expect(streamUrl('fd00::1', cam({ port: '9000' }))).toBe('http://[fd00::1]:9000/');
		expect(streamUrl('router', cam({ host: '10.0.0.1' }))).toBe('http://10.0.0.1:8080/');
		expect(streamUrl('192.168.1.1', cam({ host: '127.0.0.1' }))).toBeNull();
		expect(streamUrl('192.168.1.1', cam({ unix: '/run/cam.sock' }))).toBeNull();
	});

	it('offers a port no camera uses', () => {
		expect(freePort([])).toBe('8080');
		expect(freePort([cam({}), cam({ port: '8081' })])).toBe('8082');
	});

	it('tells why a camera is not running', () => {
		const status = {
			devices: ['/dev/video0'],
			instances: [{ running: true, device: '/dev/video0', port: '8080' }],
		} as unknown as UstreamerStatus;
		expect(cameraState(cam({}), status)).toBe('off');
		expect(cameraState(cam({ enabled: '1' }), status)).toBe('running');
		expect(cameraState(cam({ enabled: '1', port: '8081' }), status)).toBe('stopped');
		expect(cameraState(cam({ enabled: '1', device: '/dev/video9' }), status)).toBe('no_device');
	});
});
