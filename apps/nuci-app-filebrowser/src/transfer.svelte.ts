// SPDX-License-Identifier: Apache-2.0
//
// File transfers in 32 KiB pieces over /ubus. One runs at a time; the page
// shows it in a dialog and may cancel it.
import { t } from '@nuci/i18n';
import { base64, CHUNK, decode, MAX_FILE, type filebrowserApi } from './api';
import { name } from './validate';

type Api = ReturnType<typeof filebrowserApi>;

export class Transfer {
	running = $state(false);
	name = $state('');
	done = $state(0);
	size = $state(0);
	#cancelled = false;

	cancel = () => {
		this.#cancelled = true;
	};

	#begin(name: string, size: number) {
		this.name = name;
		this.size = size;
		this.done = 0;
	}

	/** Whether the last transfer was cancelled. */
	get cancelled() {
		return this.#cancelled;
	}

	async run<T>(work: () => Promise<T>): Promise<T> {
		this.#cancelled = false;
		this.running = true;
		try {
			return await work();
		} finally {
			this.running = false;
		}
	}

	/** Send one file; the router publishes it only when it is complete. */
	async send(api: Api, path: string, file: File, replace: boolean, mode: string) {
		if (this.#cancelled) return;
		if (name(file.name) || file.size > MAX_FILE) throw Error(t('filebrowser.upload_limit'));
		this.#begin(file.name, file.size);
		const { id } = await api.begin(path, file.size, replace, mode);
		try {
			while (this.done < file.size && !this.#cancelled) {
				const bytes = new Uint8Array(
					await file.slice(this.done, this.done + CHUNK).arrayBuffer(),
				);
				const { offset } = await api.chunk(id, this.done, base64(bytes));
				if (offset !== this.done + bytes.length)
					throw Error(t('filebrowser.transfer_failed'));
				this.done = offset;
			}
			if (this.#cancelled) await api.abort(id);
			else await api.finish(id);
		} catch (e) {
			await api.abort(id).catch(() => {});
			throw e;
		}
	}

	/** Fetch one file; null when it was cancelled. */
	async fetch(api: Api, path: string, label: string): Promise<Blob | null> {
		this.#begin(label, 0);
		const file = await api.stat(path);
		if (file.type !== 'file' || file.size > MAX_FILE)
			throw Error(t('filebrowser.upload_limit'));
		this.size = file.size;
		const parts: Uint8Array<ArrayBuffer>[] = [];
		while (this.done < file.size) {
			if (this.#cancelled) return null;
			const part = await api.read(file.path, this.done, file.version);
			const bytes = Uint8Array.from(decode(part.data));
			if (
				!bytes.length ||
				part.offset !== this.done + bytes.length ||
				part.size !== file.size
			)
				throw Error(t('filebrowser.transfer_failed'));
			parts.push(bytes);
			this.done = part.offset;
		}
		return new Blob(parts, { type: 'application/octet-stream' });
	}
}

export function saveAs(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
}
