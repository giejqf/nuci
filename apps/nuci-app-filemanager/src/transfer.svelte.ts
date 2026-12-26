// SPDX-License-Identifier: Apache-2.0
//
// File transfers in 32 KiB pieces over /ubus, and copies made on the router.
// One runs at a time; the page shows it in a dialog and may cancel it.
import { t } from '@nuci/i18n';
import { base64, CHUNK, decode, MAX_FILE, type filemanagerApi } from './api';
import { name } from './validate';

type Api = ReturnType<typeof filemanagerApi>;

export class Transfer {
	running = $state(false);
	name = $state('');
	done = $state(0);
	size = $state(0);
	#cancelled = false;
	#left = false;

	cancel = () => {
		this.#cancelled = true;
	};
	/** The page is gone: stop transfers, but let the router finish a copy. */
	leave = () => {
		this.#left = true;
		this.cancel();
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
		if (name(file.name) || file.size > MAX_FILE) throw Error(t('filemanager.upload_limit'));
		this.#begin(file.name, file.size);
		const { id } = await api.begin(path, file.size, replace, mode);
		try {
			while (this.done < file.size && !this.#cancelled) {
				const bytes = new Uint8Array(
					await file.slice(this.done, this.done + CHUNK).arrayBuffer(),
				);
				const { offset } = await api.chunk(id, this.done, base64(bytes));
				if (offset !== this.done + bytes.length)
					throw Error(t('filemanager.transfer_failed'));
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
			throw Error(t('filemanager.upload_limit'));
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
				throw Error(t('filemanager.transfer_failed'));
			parts.push(bytes);
			this.done = part.offset;
		}
		return new Blob(parts, { type: 'application/octet-stream' });
	}

	/** Copy a file or directory on the router; the copy appears when it is complete. */
	async copy(api: Api, from: string, to: string, label: string, revision: string) {
		this.#begin(label, 0);
		const { id } = await api.duplicate(from, to, revision);
		let asked = false;
		for (;;) {
			await new Promise((resolve) => setTimeout(resolve, 400));
			if (this.#left) return;
			if (this.#cancelled && !asked) {
				asked = true;
				await api.copyCancel(id);
			}
			const result = await api.copyStatus(id);
			if (!result.finished) continue;
			if (!result.ok && !result.cancelled) throw Error(t('filemanager.copy_failed'));
			this.#cancelled = result.cancelled;
			return;
		}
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
