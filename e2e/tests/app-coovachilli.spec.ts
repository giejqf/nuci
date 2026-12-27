// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-coovachilli/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('coovachilli: staged hotspot, DHCP, redirect, authorization, logout and reload', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () =>
			rpc.client.call<Status>('nuci.coovachilli', 'status', { id: 'nuci_guest' }),
		initial = await status(),
		before = await rpc.uci.getAll('chilli');
	const ns = 'nucicoovae2e',
		dev = 'ncce2e0',
		peer = 'ncce2e1',
		tun = 'ncctun',
		mac = '02:00:00:CC:41:02',
		origin = '172.31.254.111',
		base = `/tmp/nuci-e2e-coova-${Date.now()}`,
		comment = 'nuci-e2e-coova';
	let namespace = false,
		link = false,
		address = false,
		rule = false;
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	const ip = (...a: string[]) => exec('/sbin/ip', a);
	async function run(action: string) {
		await rpc.client.call('nuci.coovachilli', 'service', { action });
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
	const http = () =>
		ip(
			'netns',
			'exec',
			ns,
			'/usr/bin/curl',
			'-sS',
			'-D',
			'-',
			'--max-time',
			'4',
			'--noproxy',
			'*',
			`http://${origin}/nuci/`,
		);
	const authenticated = async () =>
		(await status()).instances
			.find((i) => i.id === 'nuci_guest')
			?.clients.find((c) => c.mac === mac)?.authenticated;
	const editor = page.getByTestId('cc-config-editor');
	const edit = (section: string) =>
		page
			.getByTestId('cc-config')
			.locator(`tr[data-section="${section}"]`)
			.getByRole('button', { name: /^Edit / })
			.click();
	const group = (name: string) => editor.getByRole('tab', { name, exact: true }).click();
	try {
		await stopService(rpc, 'nuci.coovachilli');
		expect(before.nuci_guest).toBeUndefined();
		expect((await rpc.file.exec('/sbin/ip', ['link', 'show', dev])).code).not.toBe(0);
		expect(await ip('netns', 'list')).not.toContain(ns);
		expect(await ip('-4', 'addr', 'show', 'dev', 'lo')).not.toContain(origin);
		await exec('/bin/mkdir', ['-m', '700', base]);
		await ip('netns', 'add', ns);
		namespace = true;
		await ip('link', 'add', dev, 'type', 'veth', 'peer', 'name', peer);
		link = true;
		await ip('link', 'set', peer, 'netns', ns);
		await ip('link', 'set', dev, 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', 'lo', 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', peer, 'address', mac, 'up');
		// A real Ethernet receiver gets completed checksums; veth otherwise leaves them partial.
		await ip(
			'netns',
			'exec',
			ns,
			'/usr/sbin/ethtool',
			'-K',
			peer,
			'tx',
			'off',
			'tso',
			'off',
			'gso',
			'off',
			'gro',
			'off',
		);
		await ip('addr', 'add', `${origin}/32`, 'dev', 'lo');
		address = true;
		await exec('/usr/sbin/nft', [
			'insert',
			'rule',
			'inet',
			'fw4',
			'input',
			'iifname',
			tun,
			'ip',
			'daddr',
			origin,
			'tcp',
			'dport',
			'80',
			'accept',
			'comment',
			`"${comment}"`,
		]);
		rule = true;
		await exec('/usr/sbin/nft', [
			'insert',
			'rule',
			'inet',
			'fw4',
			'input',
			'iifname',
			tun,
			'ip',
			'daddr',
			'10.179.41.1',
			'tcp',
			'dport',
			'4390',
			'accept',
			'comment',
			`"${comment}"`,
		]);
		await rpc.file.write(
			`${base}/dhcp.sh`,
			'#!/bin/sh\ncase "$1" in bound|renew) /sbin/ip addr replace "$ip/24" dev "$interface"; /sbin/ip route replace default via "$router" dev "$interface";; esac\n',
		);
		await exec('/bin/chmod', ['700', `${base}/dhcp.sh`]);
		await login(page, 'services/coovachilli');
		// Opening a stock instance offers NuCI's hooks; cancelling leaves the saved ones.
		const stock = Object.values(before).find((s) => s['.type'] === 'chilli')!['.name'];
		await edit(stock);
		await group('Network and DHCP');
		await expect(page.getByTestId('cc-field-ipup')).toHaveValue(
			'/usr/libexec/nuci/coovachilli-up',
		);
		await editor.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('cc-config-add').click();
		await page.getByTestId('cc-config-name').fill('cancelled');
		await editor.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('cc-config-add').click();
		await page.getByTestId('cc-config-name').fill('nuci_guest');
		await page.getByTestId('cc-enabled').check();
		// An enabled instance needs its devices.
		await page.getByTestId('cc-config-done').click();
		await expect(editor).toBeVisible();
		await expect(page.getByTestId('cc-field-tundev')).toHaveAttribute('aria-invalid', 'true');
		await page.getByTestId('cc-field-tundev').fill(tun);
		await page.getByTestId('cc-field-dhcpif').fill(dev);
		await group('Network and DHCP');
		for (const [key, value] of Object.entries({
			net: '10.179.41.0/24',
			dns1: '1.1.1.1',
			lease: '120',
		}))
			await page.getByTestId(`cc-field-${key}`).fill(value);
		await expect(page.getByTestId('cc-field-ipup')).toHaveValue(
			'/usr/libexec/nuci/coovachilli-up',
		);
		await group('Portal');
		for (const [key, value] of Object.entries({
			uamserver: 'http://portal.example.com/one',
			uamlisten: '10.179.41.1',
			uamport: '4390',
			uamdomain: '.example.org,.example.net',
		}))
			await page.getByTestId(`cc-field-${key}`).fill(value);
		await group('RADIUS');
		for (const [key, value] of Object.entries({
			radiusserver1: '127.0.0.1',
			radiusserver2: '127.0.0.1',
			radiussecret: 'nuci-test-secret',
		}))
			await page.getByTestId(`cc-field-${key}`).fill(value);
		await page.getByTestId('cc-config-done').click();
		await expect(editor).toBeHidden();
		expect((await rpc.uci.getAll('chilli')).nuci_guest).toBeUndefined();
		await apply();
		await run('restart');
		await expect
			.poll(
				async () => (await status()).instances.find((i) => i.id === 'nuci_guest')?.running,
				{ timeout: slow(30000) },
			)
			.toBe(true);
		const generated = await rpc.file.read('/var/run/chilli_nuci_guest.conf');
		expect(generated).toContain('uamdomain=".example.org,.example.net"');
		const dhcp = await ip(
			'netns',
			'exec',
			ns,
			'/sbin/udhcpc',
			'-f',
			'-q',
			'-n',
			'-i',
			peer,
			'-s',
			`${base}/dhcp.sh`,
			'-t',
			'3',
			'-T',
			'1',
		);
		expect(dhcp).not.toContain('no lease');
		expect(await ip('netns', 'exec', ns, 'ip', '-4', 'addr', 'show', 'dev', peer)).toContain(
			'10.179.41.2/24',
		);
		// While it starts, chilli can list devices of other networks as well.
		const guest = page.getByTestId(`cc-client-${mac}`);
		await expect(guest.getByTestId('cc-client-state')).toHaveText('Not signed in', {
			timeout: slow(30000),
		});
		const tables = await exec('/usr/sbin/nft', ['-j', 'list', 'tables']);
		expect(tables).toContain('nuci_chilli_6e636374756e');
		expect(await http()).toContain('Location: http://portal.example.com/one?');
		await guest.getByTestId('cc-authorize').click();
		await expect.poll(authenticated, { timeout: slow(30000) }).toBe(true);
		expect(await http()).toContain('<title>NuCI</title>');
		await expect(guest.getByTestId('cc-client-state')).toHaveText('Signed in');
		await guest.getByTestId('cc-logout').click();
		await expect.poll(authenticated, { timeout: slow(30000) }).toBe(false);
		expect(await http()).toContain('Location: http://portal.example.com/one?');
		await edit('nuci_guest');
		await group('Portal');
		await page.getByTestId('cc-field-uamserver').fill('http://portal.example.com/two');
		await page.getByTestId('cc-config-done').click();
		await apply();
		await expect
			.poll(http, { timeout: slow(30000) })
			.toContain('Location: http://portal.example.com/two?');
		await run(initial.boot ? 'disable' : 'enable');
		expect((await status()).boot).toBe(!initial.boot);
		await run('stop');
		expect(await exec('/usr/sbin/nft', ['-j', 'list', 'tables'])).not.toContain(
			'nuci_chilli_6e636374756e',
		);
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'chilli', before);
		if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
		await run(initial.boot ? 'enable' : 'disable');
		if (initial.running) await run('start');
		if (rule) {
			const ruleset = await exec('/usr/sbin/nft', [
				'-a',
				'list',
				'chain',
				'inet',
				'fw4',
				'input',
			]);
			for (const line of ruleset.split('\n'))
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
		if (address) await ip('addr', 'del', `${origin}/32`, 'dev', 'lo');
		// The link first: deleting the namespace takes its peer, and so the link, along.
		if (link) await ip('link', 'del', dev);
		if (namespace) await ip('netns', 'del', ns);
		await exec('/bin/rm', ['-rf', base]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'coovachilli',
	route: 'services/coovachilli',
	username: 'e2ecoovaview',
	ready: 'cc-config',
	readonlyControls: ['cc-start', 'cc-stop', 'cc-config-add'],
	control: { object: 'nuci.coovachilli', method: 'service', args: { action: 'stop' } },
	extraDenied: [
		{
			object: 'nuci.coovachilli',
			method: 'client',
			args: { id: 'nuci_guest', mac: '02:00:00:CC:41:02', action: 'authorize' },
		},
	],
	config: { name: 'chilli', section: 'nuci_guest', option: 'radiussecret', value: 'changed' },
});
