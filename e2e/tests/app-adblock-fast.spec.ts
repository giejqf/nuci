// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import type { Status } from '../../apps/nuci-app-adblock-fast/src/api';
import { appChecks } from '../lib/app-coverage';
import { lookup } from '../lib/dns';
import { startDnsStub } from '../lib/dns-stub';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

test('adblock-fast: local downloaded list blocks DNS, then an allow entry restores the answer', async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('adblock-fast');
	const dhcpBefore = await rpc.uci.getAll('dhcp');
	const initial = await rpc.client.call<Status>('nuci.adblock-fast', 'status');
	const name = 'ads.abf.nuci.example';
	const dnsStub = await startDnsStub({ [name]: '198.18.0.9' });
	const server = createServer((_req, res) => {
		res.writeHead(200, { 'Content-Type': 'text/plain' });
		res.end(`${name}\n`);
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '0.0.0.0', resolve);
	});
	async function waitJob() {
		await expect
			.poll(
				async () =>
					(await rpc.client.call<Status>('nuci.adblock-fast', 'status')).job.running,
				{ timeout: slow(90_000) },
			)
			.toBe(false);
	}
	/** An apply loads or unloads the lists as a job too: wait for it, only one runs at a time. */
	async function run(action: string) {
		await expect(async () => {
			await waitJob();
			await rpc.client.call('nuci.adblock-fast', 'service', { action });
		}).toPass({ timeout: slow(120_000) });
		await waitJob();
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, {
			timeout: slow(120_000),
		});
	}
	try {
		const dns = Object.entries(dhcpBefore).find(([, s]) => s['.type'] === 'dnsmasq')!;
		await rpc.uci.set('dhcp', dns[0], { noresolv: '1', server: [`10.0.2.2#${dnsStub.port}`] });
		await rpc.uci.apply(false);
		await login(page, 'services/adblock-fast');
		await page.getByTestId('abf-enabled').check();
		const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
		await tab('Resolver');
		await page.getByTestId('abf-force-dns').uncheck();
		await page.getByTestId('abf-backend').selectOption('dnsmasq.servers');
		await tab('Advanced');
		await page.getByTestId('abf-heartbeat').fill('localhost');
		await tab('Lists');
		await page.getByTestId('abf-feeds-add').click();
		await page.getByTestId('abf-feed-name').fill('NuCI local list');
		await page.getByTestId('abf-feed-url').fill('file:///etc/passwd');
		await page.getByTestId('abf-feeds-done').click();
		await expect(
			page.getByText('Enter an HTTP or HTTPS URL without embedded credentials.'),
		).toBeVisible();
		await page
			.getByTestId('abf-feed-url')
			.fill(`http://10.0.2.2:${(server.address() as AddressInfo).port}/list`);
		await page.getByTestId('abf-feeds-done').click();
		expect(await rpc.uci.get('adblock-fast', 'config', 'enabled')).toBe('0');
		await apply();
		// The apply alone loads the lists.
		await expect(page.getByTestId('abf-state')).toHaveText('Active', { timeout: slow(90_000) });
		await expect(page.getByTestId('abf-entries')).toHaveText('1');
		await expect.poll(() => lookup(rpc, name), { timeout: slow(60_000) }).toContain('NXDOMAIN');
		await expect(page.getByTestId('abf-start')).toBeDisabled();
		await tab('Look up a name');
		await page.getByTestId('abf-check-domain').fill(name);
		await page.getByTestId('abf-check').click();
		await expect(page.getByTestId('abf-check-output')).toContainText(
			`Found 1 match for '${name}'`,
			{
				timeout: slow(60_000),
			},
		);
		await tab('Own names');
		const allow = page.getByTestId('abf-allow');
		await allow.getByRole('textbox').last().fill(name);
		await allow.getByRole('button', { name: 'Add entry', exact: true }).click();
		await apply();
		expect(await rpc.uci.get('adblock-fast', 'config', 'allowed_domain')).toContain(name);
		await expect
			.poll(() => lookup(rpc, name), { timeout: slow(90_000) })
			.toContain('198.18.0.9');
		await waitJob();
		await page.getByTestId('abf-reload').click();
		await expect(page.getByTestId('abf-stop')).toBeDisabled();
		await waitJob();
		await expect(page.getByTestId('abf-state')).toHaveText('Active');

		// Switched off and applied, the lists are out of the resolver again.
		await page.getByTestId('abf-enabled').uncheck();
		await apply();
		await expect(page.getByTestId('abf-state')).toHaveText('Not loaded', {
			timeout: slow(90_000),
		});
		await expect(page.getByTestId('abf-start')).toBeDisabled();
		await expect(
			rpc.client.call('nuci.adblock-fast', 'check', { domain: 'x; reboot' }),
		).rejects.toThrow();
		await expect(
			rpc.client.call('nuci.adblock-fast', 'check', { domain: 'example.org\n' }),
		).rejects.toThrow();
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'adblock-fast', before);
		await restoreConfig(rpc, 'dhcp', dhcpBefore);
		await rpc.uci.apply(false);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.state === 'statusSuccess') await run('start');
		await new Promise<void>((resolve, reject) =>
			server.close((error) => (error ? reject(error) : resolve())),
		);
		await dnsStub.close();
		await rpc.session.logout();
	}
});

appChecks({
	id: 'adblock-fast',
	route: 'services/adblock-fast',
	username: 'e2eabfview',
	ready: 'abf-enabled',
	control: { object: 'nuci.adblock-fast', method: 'service', args: { action: 'stop' } },
	config: { name: 'adblock-fast', section: 'config', option: 'enabled', value: '1' },
});
