// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createRpc } from '../../packages/rpc/src/index';
import type { Job } from '../../apps/nuci-app-commands/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login, loginAs } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('commands: staged definitions, literal argv, downloads, bounded jobs and run-only permissions', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('nuci_commands');
	const username = 'e2ecmdrun',
		password = 'NuCI-command-runner-1';
	let user = false;
	const status = (id: string) => rpc.client.call<Job>('nuci.commands', 'status', { id });
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	async function add(
		id: string,
		executable: string,
		args: string[],
		timeout: string,
		extra = false,
	) {
		await page.getByTestId('cmd-add').click();
		await page.getByTestId('cmd-name').fill(id);
		await page.getByTestId('cmd-title').fill(id);
		await page.getByTestId('cmd-executable').fill(executable);
		await page.getByTestId('cmd-args').fill(args.join('\n'));
		await page.getByTestId('cmd-timeout').fill(timeout);
		if (extra) await page.getByTestId('cmd-param').check();
		await page.getByTestId('cmd-done').click();
		await expect(page.getByTestId('cmd-editor')).toBeHidden();
	}
	try {
		await login(page, 'system/commands');
		await page.getByTestId('cmd-add').click();
		const editor = page.getByTestId('cmd-editor');
		await page.getByTestId('cmd-name').fill('cancelled');
		await page.getByTestId('cmd-executable').fill('/tmp/program');
		await page.getByTestId('cmd-done').click();
		await expect(editor.getByText('Enter the full path of a program in')).toBeVisible();
		await editor.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await add(
			'e2e_echo',
			'/bin/echo',
			['fixed value', '$(touch /tmp/nuci-cmd-injected)'],
			'30',
			true,
		);
		await expect(page.getByTestId('cmd-run-e2e_echo')).toBeDisabled();
		expect((await rpc.uci.getAll('nuci_commands')).e2e_echo).toBeUndefined();
		await expect(
			rpc.client.call('nuci.commands', 'run', { id: 'e2e_echo', args: [] }),
		).rejects.toThrow();
		await add('e2e_sleep', '/bin/sleep', ['5'], '1');
		await add('e2e_large', '/usr/bin/seq', ['1', '100000'], '5');
		await apply();
		expect((await rpc.uci.getAll('nuci_commands')).e2e_echo).toMatchObject({
			executable: '/bin/echo',
			args: ['fixed value', '$(touch /tmp/nuci-cmd-injected)'],
			param: '1',
		});
		await page.getByTestId('cmd-run-e2e_echo').click();
		await page.getByTestId('cmd-extra').fill('extra value\n; reboot');
		await page.getByTestId('cmd-start').click();
		await expect(page.getByTestId('cmd-exit')).toHaveText('Exit status: 0', {
			timeout: slow(30000),
		});
		const expected = 'fixed value $(touch /tmp/nuci-cmd-injected) extra value ; reboot\n';
		await expect(page.getByTestId('cmd-output')).toHaveText(expected);
		const probe = await rpc.file.exec('/usr/bin/test', ['!', '-e', '/tmp/nuci-cmd-injected']);
		expect(probe.code).toBe(0);
		const download = page.waitForEvent('download');
		await page.getByTestId('cmd-download').click();
		const file = await download;
		expect(file.suggestedFilename()).toBe('e2e_echo.txt');
		expect(await readFile((await file.path())!, 'utf8')).toBe(expected);
		await page.getByTestId('cmd-run-e2e_sleep').click();
		await expect(page.getByTestId('cmd-exit')).toHaveText('Exit status: 137', {
			timeout: slow(30000),
		});
		await page.getByTestId('cmd-run-e2e_large').click();
		await expect
			.poll(
				async () => {
					const j = await status('e2e_large');
					return !j.running && j.rc != null && j.output.length === 65536;
				},
				{ timeout: slow(30000) },
			)
			.toBe(true);
		const large = await status('e2e_large');
		expect(large.output.length).toBe(65536);
		expect(large.truncated).toBe(true);
		expect(large.rc).not.toBe(0);
		await rpc.nuci.users.create({
			username,
			password,
			read: ['nuci-base', 'nuci-uci', 'nuci-app-commands'],
			write: ['nuci-commands-run'],
		});
		user = true;
		await page.getByRole('button', { name: 'Log out' }).click();
		await expect(page.getByLabel('Username')).toBeVisible();
		await loginAs(page, username, password, 'system/commands');
		await expect(page.getByTestId('cmd-config')).toBeVisible();
		await expect(page.getByTestId('cmd-add')).toHaveCount(0);
		await page.getByTestId('cmd-run-e2e_echo').click();
		await page.getByTestId('cmd-start').click();
		await expect(page.getByTestId('cmd-exit')).toHaveText('Exit status: 0', {
			timeout: slow(30000),
		});
		await page.getByRole('button', { name: 'View e2e_echo' }).click();
		await expect(page.getByTestId('cmd-executable')).toHaveAttribute('readonly');
		await expect(page.getByTestId('cmd-args')).toHaveAttribute('readonly');
		await expect(page.getByTestId('cmd-done')).toHaveCount(0);
		await editor.getByRole('button', { name: 'Close' }).click();
		const runner = createRpc({ endpoint, storage: null });
		await runner.session.login(username, password);
		try {
			await expect(
				runner.uci.set('nuci_commands', 'e2e_echo', { executable: '/bin/reboot' }),
			).rejects.toThrow();
			await expect(
				runner.client.call('nuci.commands', 'run', { id: 'e2e_sleep', args: ['1'] }),
			).rejects.toThrow();
			await expect(
				runner.client.call('nuci.commands', 'run', { id: '../echo', args: [] }),
			).rejects.toThrow();
			// Text after a line break is never let through.
			await expect(
				runner.client.call('nuci.commands', 'run', { id: 'e2e_echo\nx', args: [] }),
			).rejects.toThrow();
			await expect(
				runner.client.call('nuci.commands', 'run', { id: 'e2e_echo', args: ['a\nb'] }),
			).rejects.toThrow();
		} finally {
			await runner.session.logout();
		}
		const anonymous = createRpc({ endpoint, storage: null });
		await expect(
			anonymous.client.call('nuci.commands', 'run', { id: 'e2e_echo', args: [] }),
		).rejects.toThrow();
	} finally {
		if (user) await rpc.nuci.users.delete(username);
		await restoreConfig(rpc, 'nuci_commands', before);
		if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
		for (const id of ['e2e_echo', 'e2e_sleep', 'e2e_large'])
			await rpc.file.exec('/bin/rm', [
				'-rf',
				`/tmp/nuci-jobs/commands-${id.replaceAll('_', '-')}`,
			]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'commands',
	route: 'system/commands',
	username: 'e2ecmdview',
	ready: 'cmd-config',
	control: { object: 'nuci.commands', method: 'run', args: { id: 'e2e_echo', args: [] } },
	config: {
		name: 'nuci_commands',
		section: 'e2e_echo',
		option: 'executable',
		value: '/bin/reboot',
	},
});
