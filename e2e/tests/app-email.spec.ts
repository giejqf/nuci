// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { FileRole, Status } from '../../apps/nuci-app-email/src/api';
import { appChecks } from '../lib/app-coverage';
import { guestChannel, MailSession } from '../lib/mail';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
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
test('email: staged private files, authenticated STARTTLS, local forwarding and POP retrieval', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.email', 'status');
	const before = await rpc.uci.getAll('emailrelay'),
		initial = await status();
	const home = '/tmp/nuci-e2e-email-' + Date.now(),
		local = mkdtempSync(join(tmpdir(), 'nuci-email-'));
	const sessions: MailSession[] = [],
		uploads: string[] = [];
	const password = 'Synthetic-local-mail-1',
		username = 'nucimail';
	async function action(action: string) {
		await rpc.client.call('nuci.email', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function upload(section: string, role: FileRole, bytes: Buffer) {
		const result = await rpc.client.call<{ path: string }>('nuci.email', 'upload', {
			section,
			role,
			data: bytes.toString('base64'),
		});
		uploads.push(result.path);
		return result.path;
	}
	const mail = (port: number) => {
		const s = new MailSession(guestChannel(port));
		sessions.push(s);
		return s;
	};
	try {
		await action('stop');
		execFileSync(
			'openssl',
			[
				'req',
				'-x509',
				'-newkey',
				'rsa:2048',
				'-nodes',
				'-days',
				'2',
				'-keyout',
				join(local, 'key.pem'),
				'-out',
				join(local, 'cert.pem'),
				'-subj',
				'/CN=localhost',
				'-addext',
				'subjectAltName=DNS:localhost,IP:127.0.0.1',
			],
			{ stdio: 'ignore' },
		);
		const key = readFileSync(join(local, 'key.pem')),
			cert = readFileSync(join(local, 'cert.pem'));
		for (const [name, section] of Object.entries(before))
			if (section['.type'] === 'emailrelay')
				await rpc.uci.set('emailrelay', name, { enabled: '0' });
		await rpc.uci.add(
			'emailrelay',
			'emailrelay',
			{
				enabled: '1',
				mode: 'server',
				port: '50127',
				smtp_server_interface: ['127.0.0.1'],
				spool_dir: home + '/store',
				delivery_dir: home + '/store/in',
				server_tls: '1',
				server_tls_required: '0',
				server_tls_key: await upload('nucistore', 'server_tls_key', key),
				server_auth: await upload(
					'nucistore',
					'server_auth',
					Buffer.from(`server plain ${username} ${password}\n`),
				),
				pop: '1',
				pop_port: '50110',
				pop_server_interface: ['127.0.0.1'],
				pop_auth: await upload(
					'nucistore',
					'pop_auth',
					Buffer.from(`server plain ${username} ${password}\n`),
				),
			},
			'nucistore',
		);
		await rpc.uci.add(
			'emailrelay',
			'emailrelay',
			{
				enabled: '0',
				mode: 'proxy',
				port: '50126',
				smtp_server_interface: ['127.0.0.1'],
				spool_dir: home + '/relay',
				delivery_dir: home + '/relay/in',
				smarthost: '127.0.0.1:50127',
				client_tls: '1',
				client_tls_required: '1',
				client_tls_verify: await upload('nucirelay', 'client_tls_verify', cert),
				client_auth: await upload(
					'nucirelay',
					'client_auth',
					Buffer.from(`client plain ${username} ${password}\n`),
				),
				extra_cmdline: ['--client-tls-verify-name', 'localhost'],
			},
			'nucirelay',
		);
		await rpc.uci.apply(false);
		await login(page, 'services/email');
		await expect(page.getByTestId('email-running')).toBeVisible();
		const open = async (name: string, tab?: string) => {
			await page.getByRole('button', { name: `Edit ${name}` }).click();
			if (tab) await page.getByRole('tab', { name: tab }).click();
		};
		const done = page.getByTestId('email-instances-done');
		await open('nucistore', 'Receiving');
		// TLS without a certificate would keep the daemon from starting.
		await done.click();
		await expect(page.getByText('This field is required.')).toBeVisible();
		await page.getByRole('tab', { name: 'General' }).click();
		await expect(page.getByTestId('email-missing')).toContainText('Certificate (Receiving)');
		await done.click();
		await page.getByRole('tab', { name: 'Receiving' }).click();
		await page
			.getByTestId('email-upload-server_tls_certificate')
			.setInputFiles({ name: 'cert.pem', mimeType: 'application/x-pem-file', buffer: cert });
		await expect(page.getByTestId('email-server_tls_certificate')).toHaveValue(
			/^\/etc\/nuci-email-files\//,
			{ timeout: slow(15000) },
		);
		const stagedCert = await page.getByTestId('email-server_tls_certificate').inputValue();
		uploads.push(stagedCert);
		expect(
			await rpc.uci.get('emailrelay', 'nucistore', 'server_tls_certificate'),
		).toBeUndefined();
		await page.getByTestId('email-server_tls_required').check();
		await done.click();
		await open('nucirelay');
		await page.getByTestId('email-enabled').check();
		await done.click();
		expect(await rpc.uci.get('emailrelay', 'nucirelay', 'enabled')).toBe('0');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect((await status()).running).toBe(false);
		await page.getByTestId('email-start').click();
		await expect.poll(async () => (await status()).running_instances).toBe(2);
		expect((await status()).config_valid).toBe(true);
		expect(
			ssh(
				`/usr/bin/ucode -e 'import {stat} from "fs";print(stat(ARGV[0]).mode & 511);' '${stagedCert}'\n`,
			).trim(),
		).toBe('384');
		const direct = mail(50127);
		expect((await direct.smtp())[0]).toMatch(/^220 /);
		await direct.smtp('EHLO nuci.invalid');
		expect((await direct.smtp('MAIL FROM:<sender@nuci.invalid>'))[0]).toMatch(/^530 /);
		await direct.startTls(cert.toString());
		await direct.smtp('EHLO nuci.invalid');
		expect(
			(
				await direct.smtp(
					'AUTH PLAIN ' + Buffer.from(`\0${username}\0incorrect`).toString('base64'),
				)
			)[0],
		).toMatch(/^535 /);
		expect(
			(
				await direct.smtp(
					'AUTH PLAIN ' + Buffer.from(`\0${username}\0${password}`).toString('base64'),
				)
			)[0],
		).toMatch(/^235 /);
		await direct.smtp('QUIT');
		direct.close();
		const outgoing = mail(50126);
		await outgoing.smtp();
		await outgoing.smtp('EHLO nuci.invalid');
		for (const command of [
			'MAIL FROM:<sender@nuci.invalid>',
			'RCPT TO:<recipient@nuci.invalid>',
		])
			expect((await outgoing.smtp(command))[0]).toMatch(/^250 /);
		expect((await outgoing.smtp('DATA'))[0]).toMatch(/^354 /);
		expect(
			(
				await outgoing.smtp(
					'From: sender@nuci.invalid\r\nTo: recipient@nuci.invalid\r\nSubject: NuCI synthetic local test\r\n\r\nprivate-loopback-message\r\n.',
				)
			)[0],
		).toMatch(/^250 /);
		await outgoing.smtp('QUIT');
		outgoing.close();
		await expect
			.poll(
				async () =>
					(await status()).instances.find((i) => i.name === 'nucistore')?.queue.queued,
				{ timeout: slow(30000) },
			)
			.toBe(1);
		expect((await status()).instances.find((i) => i.name === 'nucirelay')?.queue.queued).toBe(
			0,
		);
		const pop = mail(50110);
		expect((await pop.pop())[0]).toMatch(/^\+OK/);
		await pop.startTls(cert.toString(), 'pop');
		// E-MailRelay 2.6 emits a fresh POP greeting after STLS completes.
		expect(await pop.line()).toMatch(/^\+OK/);
		const userReply = await pop.pop('USER ' + username);
		expect(userReply[0]).toMatch(/^\+OK/);
		const passReply = await pop.pop('PASS ' + password);
		expect(passReply[0]).toMatch(/^\+OK/);
		const statReply = await pop.pop('STAT');
		expect(statReply[0]).toMatch(/^\+OK 1 /);
		expect((await pop.pop('RETR 1', true)).join('\n')).toContain('private-loopback-message');
		await pop.pop('QUIT');
		pop.close();
		await open('nucistore', 'Receiving');
		await page.getByTestId('email-upload-server_tls_certificate').setInputFiles({
			name: 'replacement.pem',
			mimeType: 'application/x-pem-file',
			buffer: cert,
		});
		await expect(page.getByTestId('email-server_tls_certificate')).not.toHaveValue(stagedCert, {
			timeout: slow(15000),
		});
		const replacement = await page.getByTestId('email-server_tls_certificate').inputValue();
		uploads.push(replacement);
		await done.click();
		expect(await rpc.uci.get('emailrelay', 'nucistore', 'server_tls_certificate')).toBe(
			stagedCert,
		);
		expect(
			(await status()).instances.find((i) => i.name === 'nucistore')?.files
				.server_tls_certificate.present,
		).toBe(true);
		// The files in use are named only by the staged change now.
		await expect(page.getByTestId('email-prune')).toBeDisabled();
		await open('nucirelay', 'Receiving');
		await page.getByTestId('email-port').fill('70000');
		await done.click();
		await expect(page.getByText('Enter a port between 1 and 65535.')).toBeVisible();
		await page.getByTestId('email-port').fill('50128');
		await done.click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect.poll(async () => (await status()).running_instances).toBe(2);
		const reloaded = mail(50128);
		expect((await reloaded.smtp())[0]).toMatch(/^220 /);
		await reloaded.smtp('QUIT');
		reloaded.close();
		expect(await rpc.uci.get('emailrelay', 'nucistore', 'server_tls_certificate')).toBe(
			replacement,
		);
		const publicStatus = JSON.stringify(await status());
		for (const secret of [
			password,
			'private-loopback-message',
			'BEGIN PRIVATE KEY',
			'sender@nuci.invalid',
		])
			expect(publicStatus).not.toContain(secret);
		for (const boot of [!initial.boot, initial.boot]) {
			await page.getByTestId(boot ? 'email-enable' : 'email-disable').click();
			await expect.poll(async () => (await status()).boot).toBe(boot);
		}
	} finally {
		for (const s of sessions) s.close();
		await action('stop').catch(() => {});
		await restoreConfig(rpc, 'emailrelay', before);
		await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		if (initial.running) await action('start');
		ssh(
			`rm -rf '${home}'\n` +
				uploads
					.map((p) =>
						/^\/etc\/nuci-email-files\/file-[A-Za-z0-9]+\/data$/.test(p)
							? `rm -rf '${p.slice(0, -5)}'\n`
							: '',
					)
					.join(''),
		);
		rmSync(local, { recursive: true, force: true });
		await rpc.session.logout();
	}
});
appChecks({
	id: 'email',
	route: 'services/email',
	username: 'nucivemail',
	ready: 'email-running',
	control: { object: 'nuci.email', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.email',
			method: 'upload',
			args: { section: 'server', role: 'server_auth', data: 'c2VjcmV0' },
		},
		{ object: 'nuci.email', method: 'prune_files', args: {} },
	],
	readonlyControls: ['email-start', 'email-prune', 'email-instances-add'],
	config: { name: 'emailrelay', section: 'server', option: 'port', value: '2525' },
});
