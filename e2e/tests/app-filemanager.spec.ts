// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { FileInfo } from '../../apps/nuci-app-filemanager/src/api';
import { settled } from '../lib/a11y';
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
test('filemanager: text/hex saves, stale protection, search, metadata, recursive copy, selection and layout', async ({
	page,
}, testInfo) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null }),
		other = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	await other.session.login('root', rootPassword());
	const home = '/tmp/nuci-e2e-filemanager-' + Date.now(),
		row = (name: string) => page.getByTestId('filemanager-row-' + name),
		act = (label: string, name: string) =>
			row(name).getByRole('button', { name: `${label} ${name}`, exact: true }),
		find = page.getByTestId('filemanager-find'),
		results = page.getByTestId('filemanager-search-results'),
		// The card is titled with the directory it shows.
		shows = (path: string) =>
			expect(page.getByRole('heading', { name: path, exact: true })).toBeVisible(),
		// Messages stay for a few seconds: the last one belongs to the last action.
		toast = (text: string) =>
			expect(page.getByText(text, { exact: true }).last()).toBeVisible();
	const call = <T>(method: string, args: Record<string, unknown>) =>
		rpc.client.call<T>('nuci.filemanager', method, args);
	const stat = (path: string) => call<FileInfo>('stat', { path });
	async function navigate(path: string) {
		await page.getByRole('tab', { name: 'Files', exact: true }).click();
		await page.getByTestId('filemanager-path').fill(path);
		await page.getByTestId('filemanager-open').click();
		await shows(path);
	}
	async function named(value: string) {
		await page.getByTestId('filemanager-new-name').fill(value);
		await page.getByTestId('filemanager-confirm').click();
		await expect(page.getByRole('dialog')).toBeHidden();
	}
	async function deny(p: Promise<unknown>) {
		const e = await p.catch((e: unknown) => e);
		expect(isRpcError(e) && e.isPermissionDenied).toBe(true);
	}
	try {
		ssh(
			`set -e\numask 077\nmkdir -m 700 '${home}' '${home}/tree' '${home}/tree/sub'\nprintf '\\357\\273\\277hello 文件\n' > '${home}/text.txt'\nprintf 'nested-canary' > '${home}/tree/sub/data'\nln -s /etc/config/network '${home}/tree/link'\nprintf 'keep' > '${home}/keep'\nfor config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'\n`,
		);
		await login(page, 'system/filemanager');
		await expect(page.getByTestId('filemanager-table')).toBeVisible();
		await navigate(home);
		await act('Edit', 'text.txt').click();
		await expect(page.getByTestId('filemanager-editor-content')).toHaveValue('hello 文件\n');
		await page.getByTestId('filemanager-search').fill('文件');
		await find.click();
		await expect(results).toContainText('Matches: 1 ');
		await page.getByTestId('filemanager-editor-content').fill('changed 文件\n');
		await page.getByTestId('filemanager-editor-save').click();
		await expect(page.getByTestId('filemanager-editor-save')).toBeDisabled();
		await toast('File saved.');
		expect(
			ssh(
				`ucode -e 'import {readfile} from "fs"; print(b64enc(readfile("${home}/text.txt")));'\n`,
			),
		).toBe(Buffer.from('\ufeffchanged 文件\n').toString('base64'));

		await page.getByTestId('filemanager-search').fill('changed\\s');
		await page.getByTestId('filemanager-search-kind').selectOption('regexp');
		await find.click();
		await expect(results).toContainText('Matches: 1 ');
		await page.getByTestId('filemanager-editor-content').fill('a'.repeat(20000) + '!');
		await page.getByTestId('filemanager-search').fill('(a+)+$');
		await find.click();
		await expect(page.getByTestId('filemanager-search-error')).toHaveText(
			'The search took too long. Simplify the expression.',
		);
		// Closing asks while there are unsaved changes.
		await page.getByTestId('filemanager-editor-close').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
		await page.getByTestId('filemanager-editor-discard').click();
		await expect(page.getByTestId('filemanager-editor-content')).toHaveValue('changed 文件\n');

		// An external replacement after opening must not be overwritten.
		ssh(`printf 'external-change' > '${home}/text.txt'\n`);
		await page.getByTestId('filemanager-editor-content').fill('stale edit');
		await page.getByTestId('filemanager-editor-save').click();
		await expect(page.getByTestId('filemanager-editor-error')).not.toBeEmpty();
		expect(ssh(`cat '${home}/text.txt'\n`)).toBe('external-change');
		await page.getByTestId('filemanager-editor-discard').click();
		await expect(page.getByTestId('filemanager-editor-content')).toHaveValue('external-change');
		await page.getByTestId('filemanager-editor-close').click();
		// Binary upload, editing and download round trip.
		await page.getByTestId('filemanager-upload-open').click();
		await page.getByTestId('filemanager-files').setInputFiles({
			name: 'binary.bin',
			mimeType: 'application/octet-stream',
			buffer: Buffer.from([0, 1, 2, 254, 255]),
		});
		await page.getByTestId('filemanager-upload').click();
		await toast('Transfer complete.');
		await act('Edit', 'binary.bin').click();
		await expect(page.getByTestId('filemanager-editor-content')).toHaveValue('00 01 02 fe ff');
		await page.getByTestId('filemanager-editor-content').fill('0');
		await page.getByTestId('filemanager-editor-save').click();
		await expect(page.getByTestId('filemanager-editor-error')).toContainText(
			'Enter pairs of hex digits separated by spaces.',
		);
		await page.getByTestId('filemanager-editor-content').fill('00 7f 80 ff');
		await page.getByTestId('filemanager-editor-save').click();
		await expect(page.getByTestId('filemanager-editor-save')).toBeDisabled();
		await toast('File saved.');
		await page.getByTestId('filemanager-search').fill('7f 80');
		await page.getByTestId('filemanager-search-kind').selectOption('hex');
		await find.click();
		await expect(results).toContainText('Matches: 1 ');
		await page.getByTestId('filemanager-editor-close').click();
		const downloaded = page.waitForEvent('download');
		await act('Download', 'binary.bin').click();
		const download = await downloaded,
			dest = testInfo.outputPath('edited.bin');
		await download.saveAs(dest);
		expect(readFileSync(dest)).toEqual(Buffer.from([0, 127, 128, 255]));
		await act('Properties of', 'binary.bin').click();
		for (const mode of ['', '64', '689', '0640']) {
			await page.getByTestId('filemanager-prop-mode').fill(mode);
			await expect(page.getByTestId('filemanager-confirm')).toBeDisabled();
		}
		await page.getByTestId('filemanager-prop-mode').fill('640');
		await page.getByTestId('filemanager-prop-uid').fill('0');
		await page.getByTestId('filemanager-prop-gid').fill('1');
		await page.getByTestId('filemanager-confirm').click();
		await expect(page.getByRole('dialog')).toBeHidden();
		expect(await stat(home + '/binary.bin')).toMatchObject({ mode: 416, uid: 0, gid: 1 });
		await act('Duplicate', 'tree').click();
		await named('tree-copy');
		await toast('Copy complete.');
		await expect(row('tree-copy')).toBeVisible();
		expect(ssh(`cat '${home}/tree-copy/sub/data'\nreadlink '${home}/tree-copy/link'\n`)).toBe(
			'nested-canary/etc/config/network\n',
		);
		// Cross-session ownership also applies to copy controls.
		const original = await stat(home + '/keep'),
			u = await call<{ id: string }>('duplicate', {
				path: original.path,
				to: home + '/rpc-copy',
				revision: original.version,
			});
		await deny(other.client.call('nuci.filemanager', 'copy_status', { id: u.id }));
		await deny(other.client.call('nuci.filemanager', 'copy_cancel', { id: u.id }));
		await expect
			.poll(async () =>
				call<{ finished: boolean }>('copy_status', { id: u.id }).then((v) => v.finished),
			)
			.toBe(true);

		ssh(
			`mkdir '${home}/cancel-tree'\ni=0; while test "$i" -lt 1000; do : > '${home}/cancel-tree/file'"$i"; i=$((i+1)); done\n`,
		);
		const cancelSource = await stat(home + '/cancel-tree'),
			cancelCopy = await call<{ id: string }>('duplicate', {
				path: cancelSource.path,
				to: home + '/cancelled-tree',
				revision: cancelSource.version,
			});
		await call('copy_cancel', { id: cancelCopy.id });
		await expect
			.poll(async () =>
				call<{ finished: boolean }>('copy_status', { id: cancelCopy.id }).then(
					(v) => v.finished,
				),
			)
			.toBe(true);
		expect(await call('copy_status', { id: cancelCopy.id })).toMatchObject({
			ok: false,
			cancelled: true,
		});
		expect(
			ssh(
				`if test -e '${home}/cancelled-tree'; then echo present; else echo absent; fi\nfind '${home}' -maxdepth 1 -name '.nuci-upload-*'\n`,
			).trim(),
		).toBe('absent');

		await page.getByTestId('filemanager-newfile').click();
		await named('empty-one');
		await page.getByTestId('filemanager-newfile').click();
		await named('empty-two');
		await row('empty-one').getByRole('checkbox').check();
		await row('empty-two').getByRole('checkbox').check();
		await page.getByTestId('filemanager-batch').click();
		await expect(page.getByRole('dialog')).toContainText('empty-one');
		await expect(page.getByRole('dialog')).toContainText('empty-two');
		await page.getByTestId('filemanager-confirm').click();
		await expect(page.getByRole('dialog')).toBeHidden();
		await expect(row('empty-one')).toHaveCount(0);
		await expect(row('empty-two')).toHaveCount(0);
		expect(ssh(`cat '${home}/keep'\n`)).toBe('keep');
		// Keyboard column resizing and persistent browser-only preferences.
		const handle = page.getByRole('button', { name: 'Resize name column', exact: true });
		await handle.focus();
		await page.keyboard.press('ArrowRight');
		await page.getByRole('tab', { name: 'Layout', exact: true }).click();
		await expect(page.getByLabel('Name column (80–800 px)', { exact: true })).toHaveValue(
			'230',
		);
		await page.getByLabel('File list height (160–1200 px)', { exact: true }).fill('500');
		// Out of range: shown as an error and not used.
		await page.getByLabel('Editor height (160–1200 px)', { exact: true }).fill('50');
		await page.reload();
		await expect(page.getByTestId('filemanager-table')).toBeVisible();
		await page.getByRole('tab', { name: 'Layout', exact: true }).click();
		await expect(
			page.getByLabel('File list height (160–1200 px)', { exact: true }),
		).toHaveValue('500');
		await expect(page.getByLabel('Editor height (160–1200 px)', { exact: true })).toHaveValue(
			'480',
		);
		await navigate(home);
		await settled(page);
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await deny(call('edit_begin', { path: '/etc/config/network', revision: '', size: 0 }));
		await deny(
			call('properties', {
				path: '/etc/config/network',
				revision: '',
				mode: '600',
				uid: 0,
				gid: 0,
			}),
		);
		// A value with a line break must not pass a check of its first line only.
		for (const [method, args] of [
			['mkdir', { path: home + '/ok\n../../etc/evil' }],
			['copy_status', { id: 'transfer-abcdef\n' }],
			[
				'properties',
				{
					path: original.path,
					revision: original.version,
					mode: '644\n',
					uid: 0,
					gid: 0,
				},
			],
		] as const) {
			const e = await call(method, args).catch((e: unknown) => e);
			expect(isRpcError(e), method).toBe(true);
		}
		await deny(call('duplicate', { path: '/etc', to: home + '/forbidden', revision: '' }));
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		ssh(`rm -rf '${home}'\n`);
		await other.session.logout();
		await rpc.session.logout();
	}
});
appChecks({
	id: 'filemanager',
	route: 'system/filemanager',
	username: 'nucivmanager',
	ready: 'filemanager-table',
	readonlyControls: [
		'filemanager-mkdir',
		'filemanager-newfile',
		'filemanager-upload-open',
		'filemanager-batch',
	],
	control: {
		object: 'nuci.filemanager',
		method: 'edit_begin',
		args: { path: '/tmp/nuci-denied', revision: '', size: 0 },
	},
	extraDenied: [
		{
			object: 'nuci.filemanager',
			method: 'properties',
			args: { path: '/tmp/nuci-denied', revision: '', mode: '600', uid: 0, gid: 0 },
		},
		{
			object: 'nuci.filemanager',
			method: 'duplicate',
			args: { path: '/tmp/nuci-denied', to: '/tmp/nuci-denied2', revision: '' },
		},
		{ object: 'nuci.filemanager', method: 'copy_status', args: { id: 'invalid' } },
		{ object: 'nuci.filemanager', method: 'copy_cancel', args: { id: 'invalid' } },
		{
			object: 'nuci.filemanager',
			method: 'upload_begin',
			args: { path: '/tmp/nuci-denied', size: 0, replace: false, mode: '600' },
		},
		{
			object: 'nuci.filemanager',
			method: 'upload_chunk',
			args: { id: 'invalid', offset: 0, data: '' },
		},
		{ object: 'nuci.filemanager', method: 'upload_finish', args: { id: 'invalid' } },
		{ object: 'nuci.filemanager', method: 'upload_abort', args: { id: 'invalid' } },
		{ object: 'nuci.filemanager', method: 'mkdir', args: { path: '/tmp/nuci-denied' } },
		{
			object: 'nuci.filemanager',
			method: 'rename',
			args: { path: '/tmp/nuci-denied', to: '/tmp/nuci-denied2', revision: '' },
		},
		{
			object: 'nuci.filemanager',
			method: 'remove',
			args: { path: '/tmp/nuci-denied', revision: '' },
		},
	],
});
