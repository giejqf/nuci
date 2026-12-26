// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createServer as httpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-crowdsec-firewall-bouncer/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('crowdsec: API decisions enforce IP bans, exemptions and hook switches; TLS verification', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.crowdsec-bouncer', 'status'),
		initial = await status(),
		before = await rpc.uci.getAll('crowdsec'),
		section = Object.values(before).find((s) => s['.type'] === 'bouncer')!['.name'];
	const ns = 'nucicsbe2e',
		dev = 'ncsbe2e0',
		peer = 'ncsbe2e1',
		host = '198.18.123.1',
		comment = 'nuci-e2e-crowdsec';
	let namespace = false,
		link = false,
		rule = false,
		ban = true,
		last: boolean | null = null,
		received = 0,
		tlsErrors = 0,
		tlsReceived = 0;
	const ips = ['198.18.123.2', '198.18.123.4', '198.18.123.5', '198.18.123.6'];
	const decisions = ips.map((value, i) => ({
		id: i + 1,
		origin: 'nuci-test',
		scenario: 'nuci/test',
		scope: 'Ip',
		type: 'ban',
		value,
		duration: '10m',
	}));
	function handler(req: IncomingMessage, res: ServerResponse) {
		const reply = (code: number, data: unknown) => {
			res.writeHead(code, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(data));
		};
		if (req.headers['x-api-key'] !== 'nuci-test-api-key') {
			reply(403, {});
			return;
		}
		if (req.url?.startsWith('/v1/decisions/stream')) {
			received++;
			const startup =
				new URL(req.url, 'http://localhost').searchParams.get('startup') === 'true';
			reply(200, {
				new: ban && (startup || last !== ban) ? decisions : [],
				deleted: !ban && last !== ban ? decisions : [],
			});
			last = ban;
		} else {
			req.resume();
			reply(200, {});
		}
	}
	const certDir = mkdtempSync(join(tmpdir(), 'nuci-crowdsec-tls-'));
	execFileSync(
		'openssl',
		[
			'req',
			'-x509',
			'-newkey',
			'rsa:2048',
			'-nodes',
			'-keyout',
			join(certDir, 'key.pem'),
			'-out',
			join(certDir, 'cert.pem'),
			'-days',
			'1',
			'-subj',
			'/CN=nuci-test',
			'-addext',
			'subjectAltName=IP:10.0.2.2',
		],
		{ stdio: 'ignore' },
	);
	const http = httpServer(handler),
		https = httpsServer(
			{
				key: readFileSync(join(certDir, 'key.pem')),
				cert: readFileSync(join(certDir, 'cert.pem')),
			},
			(req, res) => {
				tlsReceived++;
				handler(req, res);
			},
		);
	https.on('tlsClientError', () => tlsErrors++);
	await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
	await new Promise<void>((r) => https.listen(0, '127.0.0.1', r));
	const httpURL = `http://10.0.2.2:${(http.address() as AddressInfo).port}/`,
		httpsURL = `https://10.0.2.2:${(https.address() as AddressInfo).port}/`;
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	const ip = (...a: string[]) => exec('/sbin/ip', a);
	const ping = async (source: string) =>
		(
			await rpc.file.exec('/sbin/ip', [
				'netns',
				'exec',
				ns,
				'/bin/ping',
				'-c',
				'1',
				'-W',
				'1',
				'-I',
				source,
				host,
			])
		).code;
	const kernel = () => exec('/usr/sbin/nft', ['-j', 'list', 'table', 'ip', 'crowdsec']);
	async function run(action: string) {
		await rpc.client.call('nuci.crowdsec-bouncer', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function apply() {
		const start = Date.now();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(Date.now() - start).toBeGreaterThanOrEqual(10000);
	}
	try {
		await stopService(rpc, 'nuci.crowdsec-bouncer');
		expect((await rpc.file.exec('/sbin/ip', ['link', 'show', dev])).code).not.toBe(0);
		expect(await ip('netns', 'list')).not.toContain(ns);
		await ip('netns', 'add', ns);
		namespace = true;
		await ip('link', 'add', dev, 'type', 'veth', 'peer', 'name', peer);
		link = true;
		await ip('link', 'set', peer, 'netns', ns);
		await ip('addr', 'add', `${host}/24`, 'dev', dev);
		await ip('link', 'set', dev, 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', 'lo', 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', peer, 'up');
		for (const a of [...ips, '198.18.123.3'])
			await ip('netns', 'exec', ns, 'ip', 'addr', 'add', `${a}/24`, 'dev', peer);
		await exec('/usr/sbin/nft', [
			'insert',
			'rule',
			'inet',
			'fw4',
			'input',
			'iifname',
			dev,
			'ip',
			'protocol',
			'icmp',
			'accept',
			'comment',
			`"${comment}"`,
		]);
		rule = true;
		await login(page, 'services/crowdsec-firewall-bouncer');
		// Switched off, a start would do nothing: the page says so instead.
		await expect(page.getByTestId('cs-off')).toBeVisible();
		await expect(page.getByTestId('cs-start')).toBeDisabled();
		await page.getByTestId('cs-field-enabled').check();
		// Values the start script would refuse are not staged.
		for (const [field, bad] of [
			['api_url', 'https://user:secret@198.51.100.1/'],
			['update_frequency', '1ms'],
			['priority', '301'],
			['log_max_backups', '101'],
		]) {
			const input = page.getByTestId(`cs-field-${field}`);
			const saved = await input.inputValue();
			await input.fill(bad!);
			await expect(input).toHaveAttribute('aria-invalid', 'true');
			await input.fill(saved);
			await expect(input).toHaveAttribute('aria-invalid', 'false');
		}
		await page.getByTestId('cs-field-api_url').fill(httpURL);
		await page.getByTestId('cs-field-api_key').fill('nuci-test-api-key');
		await page.getByTestId('cs-field-update_frequency').fill('1s');
		await page.getByLabel('Network devices 1', { exact: true }).fill(dev);
		await page.getByTestId('cs-field-api_url').focus();
		expect(await rpc.uci.get('crowdsec', section, 'api_url')).toBe(before[section]?.api_url);
		await apply();
		await page.getByTestId('cs-start').click();
		await expect(page.getByTestId('cs-running')).toHaveText('Running', {
			timeout: slow(60000),
		});
		expect(JSON.stringify(await status())).not.toContain('nuci-test-api-key');
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect.poll(kernel, { timeout: slow(30000) }).toContain('198.18.123.2');
		expect(received).toBeGreaterThan(0);
		expect(await ping('198.18.123.3')).toBe(0);
		expect(await ping('198.18.123.2')).not.toBe(0);
		await expect
			.poll(
				async () =>
					(await status()).counters.some(
						(c) => c.name === 'crowdsec-blacklists-nuci-test' && BigInt(c.packets) > 0n,
					),
				{ timeout: slow(30000) },
			)
			.toBe(true);
		await expect(page.getByTestId('cs-sets')).toContainText('crowdsec-blacklists-nuci-test');
		const file = await rpc.file.stat(
			'/var/etc/crowdsec/bouncers/crowdsec-firewall-bouncer.yaml',
		);
		expect(file.mode & 0o777).toBe(0o600);
		ban = false;
		await expect.poll(kernel, { timeout: slow(30000) }).not.toContain('198.18.123.2');
		expect(await ping('198.18.123.2')).toBe(0);
		ban = true;
		await expect.poll(kernel, { timeout: slow(30000) }).toContain('198.18.123.4');
		await page.getByLabel('Network devices 1', { exact: true }).fill('lo');
		await page.getByTestId('cs-field-api_url').focus();
		await apply();
		await expect.poll(kernel, { timeout: slow(30000) }).toContain('198.18.123.4');
		expect(await ping('198.18.123.4')).toBe(0);
		await page.getByLabel('Network devices 1', { exact: true }).fill(dev);
		await page.getByTestId('cs-field-filter_input').uncheck();
		await apply();
		await expect.poll(kernel, { timeout: slow(30000) }).toContain('crowdsec-chain-forward');
		expect(await kernel()).not.toContain('crowdsec-chain-input');
		expect(await ping('198.18.123.5')).toBe(0);
		await page.getByTestId('cs-field-filter_input').check();
		await page.getByTestId('cs-field-api_url').fill(httpsURL);
		await page.getByTestId('cs-field-nuci_tls_verify').check();
		const prior = tlsReceived;
		await apply();
		await expect.poll(() => tlsErrors, { timeout: slow(30000) }).toBeGreaterThan(0);
		expect(tlsReceived).toBe(prior);
		await page.getByTestId('cs-field-nuci_tls_verify').uncheck();
		await apply();
		await expect.poll(() => tlsReceived, { timeout: slow(30000) }).toBeGreaterThan(prior);
		await expect.poll(kernel, { timeout: slow(30000) }).toContain('198.18.123.6');
		expect(await ping('198.18.123.6')).not.toBe(0);
		await run(initial.boot ? 'disable' : 'enable');
		expect((await status()).boot).toBe(!initial.boot);
		await run('stop');
		expect((await status()).running).toBe(false);
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'crowdsec', before);
		if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
		await run(initial.boot ? 'enable' : 'disable');
		if (initial.running) await run('start');
		if (rule) {
			const rs = await exec('/usr/sbin/nft', ['-a', 'list', 'chain', 'inet', 'fw4', 'input']);
			for (const line of rs.split('\n'))
				if (line.includes(`comment "${comment}"`)) {
					const h = /handle (\d+)/.exec(line);
					if (h)
						await exec('/usr/sbin/nft', [
							'delete',
							'rule',
							'inet',
							'fw4',
							'input',
							'handle',
							h[1]!,
						]);
				}
		}
		// Removing the namespace would take its end of the pair, and so the link, with it.
		if (link) await ip('link', 'del', dev);
		if (namespace) await ip('netns', 'del', ns);
		await new Promise<void>((r) => http.close(() => r()));
		await new Promise<void>((r) => https.close(() => r()));
		rmSync(certDir, { recursive: true, force: true });
		await rpc.session.logout();
	}
});
appChecks({
	id: 'crowdsec-firewall-bouncer',
	route: 'services/crowdsec-firewall-bouncer',
	username: 'e2ecsbview',
	ready: 'cs-config',
	config: {
		name: 'crowdsec',
		section: '@bouncer[0]',
		option: 'api_url',
		value: 'http://127.0.0.1:1/',
	},
	control: { object: 'nuci.crowdsec-bouncer', method: 'service', args: { action: 'stop' } },
});
