// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-libreswan/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login, loginAs } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
const fixtureKey = 'nuci-lab-ipsec-key-not-for-production';
function ssh(script: string) {
	const port = Number(process.env.NUCI_SSH_PORT ?? '2222');
	return execFileSync(
		'bash',
		['-c', `. tools/qemu/common.sh\nNUCI_SSH_PORT=${port}\nlab_ssh 'sh -s'`],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: script,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
test('Libreswan: private credentials, native IKEv2 traffic, staged proposals/tunnels and passive runtime actions', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_LIBRESWAN_LAB, 'Requires libreswan-lab.sh local peer.');
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.libreswan', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-libreswan-' + Date.now();
	const connected = async () =>
		(await status()).tunnels.some((t) => t.id === 'nuci_lab' && t.connected);
	async function run(action: string) {
		await rpc.client.call('nuci.libreswan', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
		if (action === 'stop') await expect.poll(async () => (await status()).running).toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('lswan-running')).toBeVisible();
	}
	async function done(list: 'proposals' | 'tunnels') {
		await page.getByTestId(`lswan-${list}-done`).click();
		await expect(page.getByTestId(`lswan-${list}-editor`)).toBeHidden();
	}
	async function cancel(list: 'proposals' | 'tunnels') {
		const editor = page.getByTestId(`lswan-${list}-editor`);
		await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(editor).toBeHidden();
	}
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/libreswan '${home}/config'\nfor config in network firewall dhcp uhttpd;do sha256sum "/etc/config/$config";done > '${home}/core.sha'\ntest -S /tmp/nuci-libreswan-lab/right/pluto.ctl\n`,
		);
		await run('stop');
		const before = await rpc.uci.getAll('libreswan');
		expect(before.nuci_lab).toBeUndefined();
		await login(page, 'network/libreswan');
		await expect(page.getByTestId('lswan-running')).toBeVisible();
		await page.getByRole('tab', { name: 'Proposals', exact: true }).click();
		await page.getByTestId('lswan-proposals-add').click();
		await page.getByTestId('lswan-proposals-name').fill('cancelled');
		await cancel('proposals');
		expect(await rpc.uci.getAll('libreswan')).toEqual(before);
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('lswan-proposals-add').click();
		await page.getByTestId('lswan-proposals-name').fill('not-a-name');
		await page.getByTestId('lswan-proposals-done').click();
		await expect(page.getByText('digits and underscores, starting with')).toBeVisible();
		await page.getByTestId('lswan-proposals-name').fill('modern');
		await done('proposals');
		await page.getByRole('tab', { name: 'Tunnels', exact: true }).click();
		await page.getByTestId('lswan-tunnels-add').click();
		await page.getByTestId('lswan-tunnels-name').fill('nuci_lab');
		await page.getByTestId('lswan-field-auto').selectOption('start');
		// A network takes the place of the address, and can be taken back.
		await page.getByTestId('lswan-field-left_interface').selectOption('lan');
		await expect(page.getByTestId('lswan-field-left')).toHaveCount(0);
		await page.getByTestId('lswan-field-left_interface').selectOption('');
		await page.getByTestId('lswan-field-left').fill('198.18.240.1');
		await page.getByTestId('lswan-field-right').fill('198.18.240.2');
		await page.getByTestId('lswan-field-leftid').fill('@nuci-left');
		await page.getByTestId('lswan-field-rightid').fill('@nuci-right');
		await page
			.getByTestId('lswan-field-leftsubnets')
			.getByRole('textbox')
			.last()
			.fill('198.18.241.1/32');
		await page
			.getByTestId('lswan-field-rightsubnets')
			.getByRole('textbox')
			.last()
			.fill('198.18.242.1/32');
		await page.getByTestId('lswan-field-psk').fill('short');
		await page.getByTestId('lswan-tunnels-done').click();
		await expect(page.getByText('Enter at least 8 characters')).toBeVisible();
		await page.getByTestId('lswan-field-psk').fill('');
		await page.getByTestId('lswan-tunnels-done').click();
		await expect(page.getByTestId('lswan-conflict')).toContainText('Enter a preshared key');
		await page.getByTestId('lswan-field-psk').fill(fixtureKey);
		await page
			.getByTestId('lswan-field-ike')
			.getByRole('checkbox', { name: 'modern', exact: true })
			.check();
		await page
			.getByTestId('lswan-field-phase2alg')
			.getByRole('checkbox', { name: 'modern', exact: true })
			.check();
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done('tunnels');
		expect(await rpc.uci.getAll('libreswan')).toEqual(before);
		const began = Date.now();
		await apply();
		expect(Date.now() - began).toBeGreaterThanOrEqual(10000);
		expect((await status()).running).toBe(false);
		await page.getByRole('tab', { name: 'Global settings', exact: true }).click();
		await page.getByTestId('lswan-field-nflog_all').fill('73');
		await page.getByTestId('lswan-field-nflog_all').blur();
		await apply();
		await page.getByTestId('lswan-start').click();
		// The stock _stackmanager probes dozens of kernel modules before pluto starts.
		await expect
			.poll(async () => (await status()).running, { timeout: slow(60000) })
			.toBe(true);
		await expect.poll(connected, { timeout: slow(90000) }).toBe(true);
		const first = await status();
		expect(first.native_running).toBe(false);
		expect(first.tunnels.some((t) => t.id === 'nuci_lab' && t.phase1 && t.phase2)).toBe(true);
		expect(JSON.stringify(first)).not.toContain(fixtureKey);
		expect(first.job).not.toHaveProperty('log');
		ssh(
			"ucode - <<'UCODE'\nimport {lstat} from 'fs';for(let p in ['/tmp/nuci-libreswan-runtime','/tmp/nuci-libreswan-runtime/ipsec.conf','/tmp/nuci-libreswan-runtime/ipsec.secrets','/etc/config/libreswan']){let s=lstat(p);if(!s||s.perm.group_read||s.perm.other_read)exit(1);}\nUCODE\nping -I 198.18.241.1 -c 3 -W 3 198.18.242.1\nnft list chain inet nuci_libreswan input | grep 'group 73'\n",
		);
		await expect
			.poll(async () =>
				(await status()).tunnels
					.filter((t) => t.id === 'nuci_lab')
					.reduce((a, t) => a + t.tx, 0),
			)
			.toBeGreaterThan(0);
		await expect
			.poll(async () =>
				(await status()).tunnels
					.filter((t) => t.id === 'nuci_lab')
					.reduce((a, t) => a + t.rx, 0),
			)
			.toBeGreaterThan(0);
		await page.getByRole('tab', { name: 'Proposals', exact: true }).click();
		await page.getByRole('button', { name: 'Delete modern', exact: true }).click();
		await expect(page.getByText('modern is used by nuci_lab')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByRole('button', { name: 'Edit modern', exact: true }).click();
		await page
			.getByTestId('lswan-field-encryption_algorithm')
			.getByRole('checkbox', { name: 'aes256', exact: true })
			.check();
		await page.getByTestId('lswan-proposals-done').click();
		await expect(page.getByTestId('lswan-conflict')).toContainText('exactly one cipher');
		await cancel('proposals');
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByRole('tab', { name: 'Tunnels', exact: true }).click();
		await page.getByRole('button', { name: 'Edit nuci_lab', exact: true }).click();
		await page.getByTestId('lswan-field-auto').selectOption('add');
		await done('tunnels');
		await apply();
		await expect
			.poll(async () => (await status()).pid, { timeout: slow(60000) })
			.not.toBe(first.pid);
		await expect.poll(connected).toBe(false);
		await page.getByRole('tab', { name: 'Tunnels', exact: true }).click();
		await page.getByTestId('lswan-up-nuci_lab').click();
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(90000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
		await expect.poll(connected, { timeout: slow(30000) }).toBe(true);
		await page.getByTestId('lswan-down-nuci_lab').click();
		await page.getByTestId('lswan-confirm-down').click();
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
		await expect.poll(connected).toBe(false);
		await run('disable');
		expect((await status()).boot).toBe(false);
		await run('enable');
		expect((await status()).boot).toBe(true);
		await page.getByRole('button', { name: 'Delete nuci_lab', exact: true }).click();
		await apply();
		expect((await status()).tunnels).toEqual([]);
		await page.getByRole('tab', { name: 'Proposals', exact: true }).click();
		await page.getByRole('button', { name: 'Delete modern', exact: true }).click();
		await apply();
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		ssh(
			`set -e\nif test -f '${home}/config';then cp -p '${home}/config' /etc/config/libreswan;fi\nrm -rf '${home}'\n`,
		);
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		if (initial.running) await run('start');
		await rpc.session.logout();
	}
});
appChecks({
	id: 'libreswan',
	route: 'network/libreswan',
	username: 'nucivlswan',
	ready: 'lswan-running',
	readonlyControls: [
		'lswan-start',
		'lswan-stop',
		'lswan-restart',
		'lswan-enable',
		'lswan-disable',
	],
	control: { object: 'nuci.libreswan', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{ object: 'nuci.libreswan', method: 'tunnel', args: { id: 'missing', action: 'up' } },
	],
	config: { name: 'libreswan', section: 'globals', option: 'debug', value: 'denied' },
});
test('Libreswan: read-only global settings', async ({ page }) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const username = 'nucivlswcfg',
		password = 'NuCI-viewer-settings-test-1';
	await rpc.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-libreswan'],
		write: [],
	});
	try {
		await loginAs(page, username, password, 'network/libreswan');
		await expect(page.getByTestId('lswan-running')).toBeVisible();
		await page.getByRole('tab', { name: 'Global settings', exact: true }).click();
		expect(await page.getByTestId('lswan-field-debug').isEditable()).toBe(false);
		await expect(page.getByTestId('lswan-field-uniqueids')).toBeDisabled();
		await expect(page.getByTestId('lswan-field-nflog_all')).not.toBeEditable();
		await page.getByRole('tab', { name: 'Tunnels', exact: true }).click();
		await expect(page.getByTestId('lswan-tunnels')).toBeVisible();
		await expect(page.getByTestId('lswan-tunnels-add')).toHaveCount(0);
	} finally {
		await rpc.nuci.users.delete(username);
		await rpc.session.logout();
	}
});
