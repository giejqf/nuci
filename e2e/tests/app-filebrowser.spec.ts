// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Listing, FileInfo } from '../../apps/nuci-app-filebrowser/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function ssh(script: string) {
	return execFileSync('bash', ['-c', ". tools/qemu/common.sh\nlab_ssh 'sh -s'"], {
		cwd: fileURLToPath(new URL('../..', import.meta.url)),
		input: script,
		encoding: 'utf8',
		timeout: 30000,
	});
}
test('filebrowser: binary upload/download, hidden and paged directories, atomic cancellation and protected paths', async ({
	page,
}, testInfo) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null }),
		other = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	await other.session.login('root', rootPassword());
	const home = '/tmp/nuci-e2e-filebrowser-' + Date.now(),
		filename = 'binary 文件.bin',
		bytes = Buffer.alloc(1024 * 1024 + 17);
	for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
	const stat = (path: string) => rpc.client.call<FileInfo>('nuci.filebrowser', 'stat', { path });
	const listing = (path: string, cursor = '') =>
		rpc.client.call<Listing>('nuci.filebrowser', 'list', { path, cursor });
	const row = (name: string) => page.getByTestId('filebrowser-row-' + name);
	const act = (label: string, name: string) =>
		row(name).getByRole('button', { name: `${label} ${name}`, exact: true });
	// The card is titled with the directory it shows.
	const shows = (path: string) =>
		expect(page.getByRole('heading', { name: path, exact: true })).toBeVisible();
	const toast = (text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();
	async function navigate(path: string) {
		await page.getByTestId('filebrowser-path').fill(path);
		await page.getByTestId('filebrowser-open').click();
		await shows(path);
	}
	async function confirmName(value: string) {
		await page.getByTestId('filebrowser-new-name').fill(value);
		await page.getByTestId('filebrowser-confirm').click();
		await expect(page.getByRole('dialog')).toBeHidden();
	}
	async function denied(promise: Promise<unknown>) {
		const e = await promise.catch((e: unknown) => e);
		expect(isRpcError(e) && e.isPermissionDenied).toBe(true);
	}
	const delayChunks = async (route: Route) => {
		const body = route.request().postDataJSON() as
			{ params?: unknown[] } | { params?: unknown[] }[];
		if (
			(Array.isArray(body) ? body : [body]).some(
				(c) => c.params?.[1] === 'nuci.filebrowser' && c.params?.[2] === 'upload_chunk',
			)
		)
			await new Promise((r) => setTimeout(r, 100));
		await route.continue();
	};
	try {
		ssh(
			`set -e\numask 077\nmkdir -m 700 '${home}' '${home}/nested' '${home}/bounded'\nprintf 'hidden-fixture' > '${home}/.hidden'\nprintf 'keep' > '${home}/nested/keep'\nln -s '${home}/nested' '${home}/directory-link'\nln -s /etc/config '${home}/config-link'\nfor config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'\ni=0; while test "$i" -lt 1105; do : > '${home}/bounded/file'"$i"; i=$((i+1)); done\n`,
		);
		await login(page, 'system/filebrowser');
		await expect(page.getByTestId('filebrowser-table')).toBeVisible();
		await navigate(home);
		// Paths that leave the tree are refused before anything is sent.
		for (const path of ['relative', '/tmp/../etc', '']) {
			await page.getByTestId('filebrowser-path').fill(path);
			await expect(page.getByTestId('filebrowser-open')).toBeDisabled();
		}
		await page.getByTestId('filebrowser-path').fill(home);
		await expect(row('.hidden')).toBeVisible();
		await page.getByLabel('Show hidden files', { exact: true }).uncheck();
		await expect(row('.hidden')).toHaveCount(0);
		await page.getByLabel('Show hidden files', { exact: true }).check();
		await row('directory-link')
			.getByRole('button', { name: 'directory-link', exact: true })
			.click();
		await shows(home + '/nested');
		await page.getByTestId('filebrowser-parent').click();
		await shows(home);
		await page.getByTestId('filebrowser-mkdir').click();
		for (const name of ['', '..', 'a/b', '.nuci-upload-x']) {
			await page.getByTestId('filebrowser-new-name').fill(name);
			await expect(page.getByTestId('filebrowser-confirm')).toBeDisabled();
		}
		await confirmName('文件 dir');
		await expect(row('文件 dir')).toBeVisible();
		await page.getByTestId('filebrowser-upload-open').click();
		await page
			.getByTestId('filebrowser-files')
			.setInputFiles({ name: filename, mimeType: 'application/octet-stream', buffer: bytes });
		await page.getByTestId('filebrowser-upload').click();
		await expect(page.getByText('Transfer complete.', { exact: true })).toBeVisible({
			timeout: slow(120000),
		});
		await expect(row(filename)).toBeVisible();
		expect((await stat(home + '/' + filename)).size).toBe(bytes.length);
		expect(ssh(`sha256sum '${home}/${filename}'\n`).split(/\s/)[0]).toBe(
			createHash('sha256').update(bytes).digest('hex'),
		);
		const downloaded = page.waitForEvent('download');
		await act('Download', filename).click();
		const download = await downloaded;
		expect(download.suggestedFilename()).toBe(filename);
		const file = testInfo.outputPath('binary.bin');
		await download.saveAs(file);
		expect(readFileSync(file)).toEqual(bytes);
		await act('Rename', filename).click();
		await confirmName('renamed.bin');
		await expect(row('renamed.bin')).toBeVisible();
		await expect(row(filename)).toHaveCount(0);
		const original = await stat(home + '/renamed.bin'),
			u = await rpc.client.call<{ id: string }>('nuci.filebrowser', 'upload_begin', {
				path: original.path,
				size: 5,
				replace: true,
				mode: '',
			});
		await rpc.client.call('nuci.filebrowser', 'upload_chunk', {
			id: u.id,
			offset: 0,
			data: Buffer.from('new').toString('base64'),
		});
		await denied(
			other.client.call('nuci.filebrowser', 'upload_chunk', {
				id: u.id,
				offset: 3,
				data: 'eHg=',
			}),
		);
		await denied(other.client.call('nuci.filebrowser', 'upload_abort', { id: u.id }));
		const read = await rpc.client.call<{ data: string }>('nuci.filebrowser', 'read', {
			path: original.path,
			offset: 0,
			length: 32768,
			revision: original.version,
		});
		expect(Buffer.from(read.data, 'base64')).toEqual(bytes.subarray(0, 32768));
		await rpc.client.call('nuci.filebrowser', 'upload_abort', { id: u.id });
		expect((await stat(original.path)).version).toBe(original.version);
		await page.route('**/ubus', delayChunks);
		await page.getByTestId('filebrowser-upload-open').click();
		// An existing file is only replaced when that is switched on.
		await page.getByTestId('filebrowser-files').setInputFiles({
			name: 'renamed.bin',
			mimeType: 'application/octet-stream',
			buffer: Buffer.alloc(1),
		});
		await expect(page.getByTestId('filebrowser-upload')).toBeDisabled();
		await page.getByTestId('filebrowser-replace').check();
		await expect(page.getByTestId('filebrowser-upload')).toBeEnabled();
		await page.getByTestId('filebrowser-files').setInputFiles({
			name: 'cancel.bin',
			mimeType: 'application/octet-stream',
			buffer: Buffer.alloc(4 * 1024 * 1024, 7),
		});
		await page.getByTestId('filebrowser-upload').click();
		const transfer = page.getByTestId('filebrowser-transfer');
		await expect(transfer).toContainText('cancel.bin', { timeout: slow(30000) });
		await expect(page.getByTestId('filebrowser-progress')).toContainText('of 4 MiB');
		await transfer.getByRole('button', { name: 'Cancel', exact: true }).click();
		await toast('Transfer cancelled.');
		await expect(transfer).toBeHidden();
		await page.unroute('**/ubus', delayChunks);
		expect(
			ssh(
				`if test -e '${home}/cancel.bin'; then echo present; else echo absent; fi\n`,
			).trim(),
		).toBe('absent');
		const seen = new Set<string>();
		let cursor = '';
		do {
			const entries = await listing(home + '/bounded', cursor);
			expect(entries.entries.length).toBeLessThanOrEqual(1000);
			for (const entry of entries.entries) {
				expect(seen.has(entry.name)).toBe(false);
				seen.add(entry.name);
			}
			cursor = entries.next ?? '';
		} while (cursor);
		expect(seen.size).toBe(1105);
		await navigate(home + '/bounded');
		const firstPage = await page
			.getByTestId('filebrowser-table')
			.locator('tbody tr')
			.first()
			.getAttribute('data-testid');
		await page.getByRole('button', { name: 'Next', exact: true }).click();
		await expect(
			page.getByTestId('filebrowser-table').locator('tbody tr').first(),
		).not.toHaveAttribute('data-testid', firstPage!);
		await page.getByRole('button', { name: 'Previous', exact: true }).click();
		await expect(
			page.getByTestId('filebrowser-table').locator('tbody tr').first(),
		).toHaveAttribute('data-testid', firstPage!);
		// Going through the pages shows every entry once.
		const shownNames = new Set<string>();
		const next = page.getByRole('button', { name: 'Next', exact: true });
		for (;;) {
			const names = await page
				.getByTestId('filebrowser-table')
				.locator('tbody tr')
				.evaluateAll((rows) => rows.map((r) => r.getAttribute('data-testid') ?? ''));
			expect(names.length).toBeLessThanOrEqual(200);
			for (const name of names) expect(shownNames.has(name), name).toBe(false);
			for (const name of names) shownNames.add(name);
			if (await next.isDisabled()) break;
			await next.click();
			await expect(
				page.getByTestId('filebrowser-table').locator('tbody tr').first(),
			).not.toHaveAttribute('data-testid', names[0]!);
			await expect(page.getByTestId('filebrowser-open')).toBeEnabled();
		}
		expect(shownNames.size).toBe(1105);
		await denied(
			rpc.client.call('nuci.filebrowser', 'upload_begin', {
				path: '/etc/config/network',
				size: 0,
				replace: true,
				mode: '600',
			}),
		);
		await denied(
			rpc.client.call('nuci.filebrowser', 'upload_begin', {
				path: home + '/config-link/network',
				size: 0,
				replace: true,
				mode: '600',
			}),
		);
		await navigate(home);
		await row('config-link').getByRole('button', { name: 'config-link', exact: true }).click();
		await shows('/etc/config');
		await expect(page.getByTestId('filebrowser-protected')).toBeVisible();
		await expect(page.getByTestId('filebrowser-mkdir')).toBeDisabled();
		await expect(page.getByTestId('filebrowser-upload-open')).toBeDisabled();
		await navigate(home);
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await act('Delete', 'renamed.bin').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
		expect((await stat(original.path)).size).toBe(bytes.length);
		await act('Delete', 'renamed.bin').click();
		await page.getByTestId('filebrowser-confirm').click();
		await expect(page.getByRole('dialog')).toBeHidden();
		await expect(row('renamed.bin')).toHaveCount(0);
		// Directories that are not empty stay; the dialog says why.
		await act('Delete', 'nested').click();
		await page.getByTestId('filebrowser-confirm').click();
		await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
		await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(ssh(`cat '${home}/nested/keep'\n`)).toBe('keep');
		// A name with a line break must not pass a check of its first line only.
		const refused = await rpc.client
			.call('nuci.filebrowser', 'mkdir', { path: home + '/ok\n../../etc/evil' })
			.catch((e: unknown) => e);
		expect(isRpcError(refused)).toBe(true);
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await page.unroute('**/ubus', delayChunks).catch(() => {});
		ssh(`rm -rf '${home}'\n`);
		await other.session.logout();
		await rpc.session.logout();
	}
});
appChecks({
	id: 'filebrowser',
	route: 'system/filebrowser',
	username: 'nucivfiles',
	ready: 'filebrowser-table',
	readonlyControls: ['filebrowser-mkdir', 'filebrowser-upload-open'],
	control: {
		object: 'nuci.filebrowser',
		method: 'upload_begin',
		args: { path: '/tmp/nuci-denied', size: 0, replace: false, mode: '600' },
	},
	extraDenied: [
		{
			object: 'nuci.filebrowser',
			method: 'upload_chunk',
			args: { id: 'invalid', offset: 0, data: '' },
		},
		{ object: 'nuci.filebrowser', method: 'upload_finish', args: { id: 'invalid' } },
		{ object: 'nuci.filebrowser', method: 'upload_abort', args: { id: 'invalid' } },
		{
			object: 'nuci.filebrowser',
			method: 'remove',
			args: { path: '/tmp/nuci-denied', revision: '' },
		},
		{ object: 'nuci.filebrowser', method: 'mkdir', args: { path: '/tmp/nuci-denied' } },
		{
			object: 'nuci.filebrowser',
			method: 'rename',
			args: { path: '/tmp/nuci-denied', to: '/tmp/nuci-denied2', revision: '' },
		},
	],
});
