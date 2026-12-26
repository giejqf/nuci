// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';
import type { Validator } from '@nuci/ui';
import type { UstreamerStatus } from './api';

/** What the init script passes for an option that is not set. */
export const DEFAULTS = {
	device: '/dev/video0',
	resolution: '640x480',
	format: 'YUYV',
	encoder: 'CPU',
	quality: '80',
	desired_fps: '0',
	device_timeout: '5',
	host: '::',
	port: '8080',
} as const;

export const FORMATS = 'YUYV YVYU UYVY YUV420 YVU420 RGB565 RGB24 BGR24 GREY MJPEG JPEG'.split(' ');

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const pattern =
	(re: RegExp, key: string): Validator =>
	(v) =>
		v === '' || re.test(v) ? null : key;

export const deviceNode = pattern(/^\/dev\/[A-Za-z0-9_./-]+$/, 'app.ustreamer.invalid_device');
export const absolutePath = pattern(/^\/\S*$/, 'app.ustreamer.invalid_path');
export const fileMode = pattern(/^[0-7]{3,4}$/, 'app.ustreamer.invalid_mode');
export const instanceId = pattern(/^[a-zA-Z0-9./+_-]*$/, 'app.ustreamer.invalid_id');

/** Frame size as ustreamer accepts it: 160x120 to 15360x8640. */
export const resolution: Validator = (v) => {
	if (v === '') return null;
	const m = /^(\d{1,5})x(\d{1,5})$/.exec(v);
	const [w, h] = [Number(m?.[1]), Number(m?.[2])];
	return m && w >= 160 && w <= 15360 && h >= 120 && h <= 8640
		? null
		: 'app.ustreamer.invalid_resolution';
};

/** A camera control: a number, "default" and, where the camera has it, "auto". */
export const control =
	(auto: boolean): Validator =>
	(v) =>
		v === '' || v === 'default' || (auto && v === 'auto') || /^-?\d{1,9}$/.test(v)
			? null
			: auto
				? 'app.ustreamer.invalid_control_auto'
				: 'app.ustreamer.invalid_control';

/** Name of a shared-memory object with the suffix ustreamer asks for. */
export const sinkName =
	(kind: string): Validator =>
	(v) =>
		v === '' || new RegExp(`^[A-Za-z0-9_-][A-Za-z0-9._:-]*[.:]${kind}$`).test(v)
			? null
			: `app.ustreamer.invalid_sink_${kind}`;

export const on = (v: unknown) => ['1', 'on', 'true', 'yes', 'enabled'].includes(text(v));

const local = (host: string) => /^(127\.|localhost$|::1$)/.test(host);

/** Where the browser finds a camera's stream; null when only the router can reach it. */
export function streamUrl(hostname: string, cam: UciSection): string | null {
	const host = text(cam.host) || DEFAULTS.host;
	if (text(cam.unix) || local(host)) return null;
	const at = ['::', '0.0.0.0', '*'].includes(host) ? hostname : host;
	const name = at.includes(':') && !at.startsWith('[') ? `[${at}]` : at;
	return `http://${name}:${text(cam.port) || DEFAULTS.port}/`;
}

/** The next port from 8080 up that no other camera uses. */
export function freePort(cams: UciSection[]): string {
	const used = new Set(cams.map((c) => text(c.port) || DEFAULTS.port));
	let port = Number(DEFAULTS.port);
	while (used.has(String(port))) port++;
	return String(port);
}

export type CameraState = 'off' | 'running' | 'no_device' | 'stopped';

/** State of a saved camera: the init script skips one that is off or has no device. */
export function cameraState(cam: UciSection, status: UstreamerStatus | null): CameraState {
	const device = text(cam.device) || DEFAULTS.device;
	const port = text(cam.port) || DEFAULTS.port;
	if (!on(cam.enabled)) return 'off';
	if (status?.instances.some((i) => i.running && i.device === device && i.port === port))
		return 'running';
	return status && device.startsWith('/dev/video') && !status.devices.includes(device)
		? 'no_device'
		: 'stopped';
}
