// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface Resource {
	id: string;
	name?: string;
	image?: string;
	state?: string;
	tags?: string[];
	driver?: string;
	size?: number;
	[key: string]: unknown;
}
export interface Status {
	connected: boolean;
	updated: number | null;
	version?: string;
	api?: string;
	info: Record<string, string | number>;
	containers: Resource[];
	images: Resource[];
	networks: Resource[];
	volumes: Resource[];
	events: Record<string, unknown>[];
	auth_profiles: string[];
	errors?: Record<string, number>;
	truncated?: string[];
	daemon_running: boolean;
	boot: boolean;
	refresh: { running: boolean; rc?: number | null };
	action: { running: boolean };
	service: { running: boolean; rc?: number | null };
}
export interface Job {
	id: string;
	operation: string;
	running: boolean;
	ok?: boolean;
	code?: number;
	error?: string;
	data?: Json;
}
export interface ConsoleState {
	running: boolean;
	error: string | null;
	data: string;
	offset: number;
	truncated: boolean;
}
export const dockerApi = (host: HostContext) => {
	const call = <T>(method: string, args: Record<string, unknown> = {}) =>
		host.call<T>('nuci.docker', method, args);
	return {
		status: () => call<Status>('status'),
		refresh: () => call<{ id?: string; running: boolean }>('refresh'),
		request: (operation: string, params: Record<string, unknown>) =>
			call<{ id: string }>('request', { operation, payload: JSON.stringify(params) }),
		job: (id: string) => call<Job>('job', { id }),
		cancel: (id: string) => call('cancel', { id }),
		jobRemove: (id: string) => call('job_remove', { id }),
		service: (action: string) => call('service', { action }),
		uploadBegin: (size: number) => call<{ id: string }>('upload_begin', { size }),
		uploadChunk: (id: string, offset: number, data: string) =>
			call<{ offset: number }>('upload_chunk', { id, offset, data }),
		transferRead: (id: string, offset: number) =>
			call<{ data: string; offset: number; size: number; done: boolean }>('transfer_read', {
				id,
				offset,
				length: 32768,
			}),
		transferRemove: (id: string) => call('transfer_remove', { id }),
		consoleBegin: (params: Record<string, unknown>) =>
			call<{ id: string }>('console_begin', { payload: JSON.stringify(params) }),
		consoleStatus: (id: string, offset: number) =>
			call<ConsoleState>('console_status', { id, offset }),
		consoleWrite: (id: string, data: string) => call('console_write', { id, data }),
		consoleClose: (id: string) => call('console_close', { id }),
	};
};
export function encodeBytes(bytes: Uint8Array): string {
	let value = '';
	for (const b of bytes) value += String.fromCharCode(b);
	return btoa(value);
}
export function decodeBytes(value: string): Uint8Array {
	return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
