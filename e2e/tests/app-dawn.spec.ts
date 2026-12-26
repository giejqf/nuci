// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-dawn/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
const bssid = '02:11:22:33:44:55',
	address = '02:aa:bb:cc:dd:ee';
function peer() {
	const messages: [string, Record<string, unknown>][] = [
		[
			'clients',
			{
				bssid,
				ssid: 'NuCI DAWN lab',
				freq: 5180,
				ht_supported: true,
				vht_supported: true,
				channel_utilization: 64,
				num_sta: 1,
				ap_weight: 0,
				neighbor_report: '02112233445500000000732409',
				iface: 'wlan-test',
				hostname: 'lab-peer',
				clients: {
					[address]: {
						auth: true,
						assoc: true,
						authorized: true,
						preauth: false,
						wds: false,
						wmm: true,
						ht: true,
						vht: true,
						wps: false,
						mfp: false,
						aid: 1,
						rrm: [112, 0, 0, 0, 0],
					},
				},
			},
		],
		[
			'probe',
			{
				bssid,
				address,
				target: bssid,
				signal: -57,
				freq: 5180,
				ht_capabilities: {},
				vht_capabilities: {},
				rcpi: 106,
				rsni: 50,
			},
		],
	];
	for (const [method, data] of messages) {
		const body = Buffer.from(JSON.stringify({ method, data: JSON.stringify(data) }) + '\0'),
			header = Buffer.alloc(4);
		header.writeUInt32BE(body.length + 4);
		execFileSync('bash', ['-c', ". tools/qemu/common.sh\nlab_ssh 'nc 127.0.0.1 18126'"], {
			input: Buffer.concat([header, body]),
			timeout: 10000,
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
		});
	}
}
test('dawn: native TCP peer, AP/client/hearing reports, applied scores and expiry', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.dawn', 'status'),
		initial = await status(),
		before = await rpc.uci.getAll('dawn');
	async function action(action: string) {
		await rpc.client.call('nuci.dawn', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	let timer: ReturnType<typeof setInterval> | undefined;
	try {
		await action('stop');
		const network = Object.entries(before).find(([, s]) => s['.type'] === 'network')![0],
			times = Object.entries(before).find(([, s]) => s['.type'] === 'times')![0];
		await rpc.uci.set('dawn', network, {
			tcp_ip: '127.0.0.1',
			tcp_port: '18126',
			network_option: '3',
			use_symm_enc: '0',
			server_ip: '',
		});
		await rpc.uci.set('dawn', times, {
			remove_ap: '12',
			remove_probe: '12',
			remove_client: '12',
		});
		await rpc.uci.set('dawn', '802_11a', { initial_score: '100' });
		await rpc.uci.apply(false);
		await action('start');
		await expect
			.poll(
				async () => {
					try {
						peer();
						return true;
					} catch {
						return false;
					}
				},
				{ timeout: slow(30000) },
			)
			.toBe(true);
		timer = setInterval(() => {
			try {
				peer();
			} catch {
				/* Native service may be restarting. */
			}
		}, 3000);
		await expect.poll(async () => (await status()).probes[0]?.score).toBe(125);
		await test.info().attach('nuci.dawn status', {
			body: JSON.stringify(await status(), null, 2),
			contentType: 'application/json',
		});
		await login(page, 'network/dawn');
		await expect(page.getByTestId('dawn-network')).toContainText('lab-peer');
		await expect(page.getByTestId('dawn-clients')).toContainText(address);
		await expect(page.getByTestId('dawn-hearing')).toContainText('-57');
		await expect(page.getByTestId('dawn-hearing')).toContainText('125');
		await page.getByRole('tab', { name: 'Scores' }).click();
		await page.getByTestId('dawn-802_11a-initial_score').fill('140');
		expect(await rpc.uci.get('dawn', '802_11a', 'initial_score')).toBe('100');
		expect((await status()).probes[0]?.score).toBe(125);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(await rpc.uci.get('dawn', '802_11a', 'initial_score')).toBe('140');
		await expect
			.poll(async () => (await status()).probes[0]?.score, { timeout: slow(30000) })
			.toBe(165);
		await page.getByRole('tab', { name: 'Reports' }).click();
		await expect(page.getByTestId('dawn-hearing')).toContainText('165');
		await page.getByTestId('dawn-reload').click();
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
		await action(initial.boot ? 'disable' : 'enable');
		expect((await status()).boot).toBe(!initial.boot);
		clearInterval(timer);
		timer = undefined;
		await expect
			.poll(async () => (await status()).aps.length, { timeout: slow(40000) })
			.toBe(0);
		await expect(page.getByTestId('dawn-empty')).toBeVisible({ timeout: slow(15000) });
		await expect(
			rpc.client.call('nuci.dawn', 'service', { action: 'restart;reboot' }),
		).rejects.toThrow();
		await page.getByTestId('dawn-stop').click();
		await expect(page.getByTestId('dawn-running')).toHaveText('Stopped', {
			timeout: slow(30000),
		});
	} finally {
		if (timer) clearInterval(timer);
		await action('stop');
		await restoreConfig(rpc, 'dawn', before);
		await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		if (initial.running) await action('start');
		await rpc.session.logout();
	}
});
appChecks({
	id: 'dawn',
	route: 'network/dawn',
	username: 'e2edawnview',
	ready: 'dawn-running',
	control: { object: 'nuci.dawn', method: 'service', args: { action: 'stop' } },
	config: { name: 'dawn', section: '@network[0]', option: 'tcp_port', value: '18126' },
});
