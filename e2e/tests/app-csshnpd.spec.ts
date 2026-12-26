// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createServer, type Socket, type AddressInfo } from 'node:net';
import { generateKeyPairSync, randomBytes, createCipheriv } from 'node:crypto';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-csshnpd/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function keys() {
	const { publicKey, privateKey } = generateKeyPairSync('rsa', {
			modulusLength: 2048,
			publicKeyEncoding: { type: 'spki', format: 'der' },
			privateKeyEncoding: { type: 'pkcs8', format: 'der' },
		}),
		key = randomBytes(32);
	const enc = (v: Buffer) => {
		const plain = Buffer.from(v.toString('base64')),
			pad = 16 - (plain.length % 16),
			c = createCipheriv('aes-256-ctr', key, Buffer.alloc(16));
		return Buffer.concat([
			c.update(Buffer.concat([plain, Buffer.alloc(pad, pad)])),
			c.final(),
		]).toString('base64');
	};
	return JSON.stringify({
		aesPkamPublicKey: enc(publicKey),
		aesPkamPrivateKey: enc(privateKey),
		aesEncryptPublicKey: enc(publicKey),
		aesEncryptPrivateKey: enc(privateKey),
		selfEncryptionKey: key.toString('base64'),
	});
}
test('csshnpd: native keys and directory connection, staged restart and bounded enrollment failure', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.csshnpd', 'status'),
		initial = await status(),
		before = await rpc.uci.getAll('sshnpd'),
		section = Object.keys(before).find((k) => before[k]!['.type'] === 'sshnpd')!;
	let received = 0,
		closeQuickly = false;
	const sockets = new Set<Socket>();
	const server = createServer((socket) => {
		received++;
		sockets.add(socket);
		socket.on('error', () => {});
		socket.on('close', () => sockets.delete(socket));
		socket.on('data', () => {
			if (closeQuickly) socket.destroy();
		});
		if (closeQuickly) socket.destroy();
	});
	await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
	const port = (server.address() as AddressInfo).port,
		home = `/tmp/nuci-e2e-csshnpd-${Date.now()}`,
		keypath = `${home}/.atsign/keys/@nucitest_key.atKeys`;
	async function exec(command: string, params: string[]) {
		const r = await rpc.file.exec(command, params);
		expect(r.code, r.stderr).toBe(0);
		return r.stdout ?? '';
	}
	async function action(action: string) {
		await rpc.client.call('nuci.csshnpd', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	const edit = () => page.getByRole('button', { name: /^Edit / }).click();
	try {
		await action('stop');
		if (before[section]!.enabled !== '0') {
			await rpc.uci.set('sshnpd', section, { enabled: '0' });
			await rpc.uci.apply(false);
		}
		await exec('/bin/mkdir', ['-p', '-m', '700', `${home}/.atsign/keys`]);
		await rpc.file.write(keypath, keys());
		await exec('/bin/chmod', ['600', keypath]);
		await login(page, 'network/csshnpd');
		await expect(page.getByTestId('cssh-none')).toBeVisible();
		await expect(page.getByTestId('cssh-start')).toBeDisabled();
		const editor = page.getByTestId('cssh-devices-editor');
		await edit();
		await editor.getByTestId('cssh-atsign').fill('@nucitest');
		await editor.getByTestId('cssh-manager').fill('@nucimanager');
		await editor.getByTestId('cssh-device').fill('nucitest');
		await editor.getByTestId('cssh-home').fill(home);
		await editor.getByTestId('cssh-otp').fill('ABC123');
		await editor.getByTestId('cssh-enabled').check();
		// The daemon refuses more than 64 cached decisions; Done does so first.
		const args = editor.getByTestId('cssh-args');
		await args.fill('--policy-cache-size=65');
		await page.getByTestId('cssh-devices-done').click();
		await expect(args).toHaveAttribute('aria-invalid', 'true');
		await args.fill(
			`--root-domain=10.0.2.2:${port} --permit-open=localhost:22 --policy-cache-size=4 --client-key-check-secs=30`,
		);
		await page.getByTestId('cssh-devices-done').click();
		await expect(editor).toBeHidden();
		expect(await rpc.uci.get('sshnpd', section, 'atsign')).toBe(before[section]!.atsign);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(await rpc.uci.get('sshnpd', section, 'home')).toBe(home);
		await expect(page.getByTestId('cssh-state')).toHaveText('Stopped');
		await expect(page.getByTestId('cssh-keys')).toHaveCount(0);
		await page.getByTestId('cssh-enroll-open').click();
		const enroll = page.getByTestId('cssh-enroll');
		await expect(enroll).toBeDisabled();
		const dialog = page.getByTestId('cssh-enroll-dialog');
		await expect(dialog).toContainText('already has its keys');
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await page.getByTestId('cssh-start').click();
		await expect.poll(() => received, { timeout: slow(30000) }).toBeGreaterThan(0);
		await expect
			.poll(async () => (await status()).instances[0]?.running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('cssh-state')).toHaveText('Running');
		await expect(page.getByTestId('cssh-stale')).toHaveCount(0);
		expect((await status()).restart_needed).toBe(false);
		const metadata = JSON.stringify(await status());
		expect(metadata).not.toContain('ABC123');
		expect(metadata).not.toContain('selfEncryptionKey');
		await edit();
		await editor.getByTestId('cssh-device').fill('nucitest2');
		await page.getByTestId('cssh-devices-done').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		// The init script has no reload trigger: the page says so until the restart.
		await expect(page.getByTestId('cssh-stale')).toBeVisible({ timeout: slow(15000) });
		await page.getByTestId('cssh-restart').click();
		await expect(page.getByTestId('cssh-stale')).toHaveCount(0, { timeout: slow(30000) });
		await expect(page.getByTestId('cssh-failed')).toHaveCount(0);
		await expect
			.poll(async () => {
				const s = await rpc.client.call<
					Record<string, { instances?: Record<string, { command?: string[] }> }>
				>('service', 'list', { name: 'sshnpd' });
				return Object.values(s.sshnpd?.instances ?? {}).some((v) =>
					v.command?.includes('nucitest2'),
				);
			})
			.toBe(true);
		await action(initial.boot ? 'disable' : 'enable');
		expect((await status()).boot).toBe(!initial.boot);
		await action('stop');
		for (const socket of sockets) socket.destroy();
		closeQuickly = true;
		await exec('/bin/rm', ['-f', keypath]);
		await expect(page.getByTestId('cssh-keys')).toHaveText('Not enrolled', {
			timeout: slow(15000),
		});
		await page.getByTestId('cssh-enroll-open').click();
		await expect(page.getByTestId('cssh-approve')).toHaveText(
			'at_activate approve -a @nucitest --arx noports --drx nucitest2',
		);
		const previous = received;
		await enroll.click();
		await expect.poll(() => received, { timeout: slow(30000) }).toBeGreaterThan(previous);
		await expect
			.poll(async () => (await status()).enrollment.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).enrollment.rc).not.toBe(0);
		await expect(page.getByTestId('cssh-enrollment-result')).toContainText(
			'The enrollment failed',
		);
		expect((await status()).instances[0]?.has_keys).toBe(false);
		await expect(
			rpc.client.call('nuci.csshnpd', 'enroll', { section: '../other' }),
		).rejects.toThrow();
	} finally {
		await action('stop');
		for (const socket of sockets) socket.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await restoreConfig(rpc, 'sshnpd', before);
		await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		if (initial.instances.some((v) => v.running)) await action('start');
		await exec('/bin/rm', ['-rf', home]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'csshnpd',
	route: 'network/csshnpd',
	username: 'e2ecsshview',
	ready: 'cssh-running',
	control: { object: 'nuci.csshnpd', method: 'service', args: { action: 'stop' } },
	extraDenied: [{ object: 'nuci.csshnpd', method: 'enroll', args: { section: 'config' } }],
	config: { name: 'sshnpd', section: '@sshnpd[0]', option: 'device', value: 'forbidden' },
});
