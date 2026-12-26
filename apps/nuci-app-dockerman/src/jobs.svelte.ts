// SPDX-License-Identifier: Apache-2.0
// Runs one Engine operation at a time as a job on the router and moves tar
// archives in chunks.
import { t } from '@nuci/i18n';
import { decodeBytes, encodeBytes, type dockerApi, type Json } from './api';

export const FILE_LIMIT = 256 * 1024 * 1024;
const CHUNK = 32768;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The page is gone; nobody waits for the result any more. */
class Left extends Error {}

export class Jobs {
	/** Operation in progress. */
	current = $state<string | null>(null);
	/** Bytes moved so far. */
	moved = $state<{ done: number; total: number } | null>(null);
	private job: string | null = null;
	private left = false;

	constructor(private readonly host: () => ReturnType<typeof dockerApi>) {}

	private get api() {
		return this.host();
	}

	get busy() {
		return this.current !== null;
	}

	/** Resolves with the Engine's answer; rejects with a readable message. */
	async run(
		operation: string,
		params: Record<string, unknown>,
		file?: File | null,
	): Promise<Json | undefined> {
		this.current = operation;
		let upload: string | undefined;
		try {
			if (file) upload = await this.upload(file);
			const { id } = await this.request(operation, {
				...params,
				...(upload && { upload }),
			});
			this.job = id;
			const out = await this.wait(id);
			if (!out.ok) throw new Error(message(out.error));
			const saved = (out.data as { download?: Json } | null | undefined)?.download;
			if (typeof saved === 'string') await this.download(saved, operation, params);
			return out.data;
		} finally {
			if (this.job) await this.api.jobRemove(this.job).catch(() => {});
			if (upload) await this.api.transferRemove(upload).catch(() => {});
			this.job = this.current = this.moved = null;
		}
	}

	private async request(operation: string, params: Record<string, unknown>) {
		try {
			return await this.api.request(operation, params);
		} catch (e) {
			// The router takes one operation at a time.
			const { code } = e as { code?: number };
			if (code === 6) throw new Error(t('dockerman.error.busy'), { cause: e });
			if (code === 2) throw new Error(t('dockerman.error.invalid_request'), { cause: e });
			throw e;
		}
	}

	async cancel() {
		if (this.job) await this.api.cancel(this.job);
	}

	leave() {
		this.left = true;
	}

	private async wait(id: string) {
		for (;;) {
			const out = await this.api.job(id);
			if (!out.running && (out.ok !== undefined || out.error)) return out;
			if (this.left) throw new Left();
			await pause(400);
		}
	}

	private async upload(file: File): Promise<string> {
		const { id } = await this.api.uploadBegin(file.size);
		try {
			for (let offset = 0; offset < file.size;) {
				if (this.left) throw new Left();
				const bytes = new Uint8Array(
					await file.slice(offset, offset + CHUNK).arrayBuffer(),
				);
				const out = await this.api.uploadChunk(id, offset, encodeBytes(bytes));
				if (out.offset !== offset + bytes.length)
					throw new Error(t('dockerman.error.transfer'));
				offset = out.offset;
				this.moved = { done: offset, total: file.size };
			}
			return id;
		} catch (e) {
			await this.api.transferRemove(id).catch(() => {});
			throw e;
		}
	}

	private async download(id: string, operation: string, params: Record<string, unknown>) {
		const parts: ArrayBuffer[] = [];
		try {
			for (let offset = 0; ;) {
				if (this.left) throw new Left();
				const chunk = await this.api.transferRead(id, offset);
				if (chunk.offset <= offset && !chunk.done)
					throw new Error(t('dockerman.error.transfer'));
				parts.push(decodeBytes(chunk.data).buffer as ArrayBuffer);
				offset = chunk.offset;
				this.moved = { done: offset, total: chunk.size };
				if (chunk.done) break;
			}
		} finally {
			await this.api.transferRemove(id).catch(() => {});
		}
		const url = URL.createObjectURL(new Blob(parts, { type: 'application/x-tar' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = `${fileName(String(params.id ?? operation))}.tar`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}

const fileName = (name: string) =>
	(/^(sha256:)?[0-9a-f]{64}$/.test(name)
		? name.replace('sha256:', '').slice(0, 12)
		: name
	).replace(/[^A-Za-z0-9_.-]+/g, '-');

const known = [
	'unavailable',
	'worker_failed',
	'canceled',
	'request_failed',
	'invalid_request',
	'invalid_upload',
	'storage_unavailable',
	'unknown_auth',
	'exec_failed',
	'timeout',
];
/** The router's own error codes are translated; the Engine's messages are not. */
export function message(error: string | null | undefined): string {
	if (!error) return t('dockerman.error.request_failed');
	return known.includes(error) ? t(`dockerman.error.${error}`) : error;
}
