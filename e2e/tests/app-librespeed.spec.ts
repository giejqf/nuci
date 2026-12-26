// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status, Config, Entry, History, Links } from '../../apps/nuci-app-librespeed/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login, loginAs } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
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

/**
 * The LibreSpeed HTTP protocol on the lab host: the guest reaches it through its
 * wan link (10.0.2.2 in QEMU's user network). Since librespeed-common r9 a test
 * needs a real link, loopback is refused.
 */
async function speedServer() {
	const block = Buffer.alloc(1 << 20, 0x5a);
	const server = createServer((req, res) => {
		const url = new URL(req.url ?? '/', 'http://localhost');
		res.on('error', () => {});
		if (url.pathname === '/servers.json') {
			const list = [
				{
					id: 1,
					name: 'NuCI Local LibreSpeed',
					server: `http://${req.headers.host}/`,
					dlURL: 'garbage',
					ulURL: 'empty',
					pingURL: 'empty',
					getIpURL: 'getIP',
				},
			];
			res.setHeader('Content-Type', 'application/json').end(JSON.stringify(list));
		} else if (url.pathname === '/garbage') {
			let chunks = Number(url.searchParams.get('ckSize') ?? 4);
			const more = () => {
				while (chunks-- > 0) if (!res.write(block)) return void res.once('drain', more);
				res.end();
			};
			more();
		} else if (url.pathname === '/getIP') {
			res.end(JSON.stringify({ processedString: '203.0.113.42 - Example Broadband' }));
		} else {
			req.resume().on('end', () => res.end());
		}
	});
	await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
	return {
		list: `http://10.0.2.2:${(server.address() as AddressInfo).port}/servers.json`,
		close() {
			server.closeAllConnections();
			server.close();
		},
	};
}

test('LibreSpeed: native measurement/stop over wan, staged settings, cron, raw history and daily aggregation', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('librespeed', 'status'),
		config = () => rpc.client.call<Config>('librespeed', 'config'),
		result = () => rpc.client.call<Entry>('librespeed', 'result'),
		history = (from = 0) =>
			rpc.client.call<History>('librespeed', 'history', { from, to: 0, limit: 5000 });
	const home = '/tmp/nuci-e2e-librespeed-' + Date.now();
	const server = await speedServer();
	const field = (id: string) => page.getByTestId('lspeed-field-' + id);
	const day = (group: string, name: string) =>
		page.getByTestId(group).getByRole('checkbox', { name });
	const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
	expect((await status()).running).toBe(false);
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/librespeed '${home}/config'\nif test -e /etc/crontabs/root;then cp -p /etc/crontabs/root '${home}/crontab';fi\nif test -d /tmp/librespeed;then cp -pr /tmp/librespeed '${home}/state';fi\nfor config in network wireless firewall dhcp uhttpd;do sha256sum "/etc/config/$config";done > '${home}/core.sha'\nwhile uci -q delete librespeed.@schedule[0];do :;done\nuci set librespeed.main.interface=wan\nuci set librespeed.main.nuci_preserved=yes\nuci set librespeed.schedule.enabled=0\nuci set librespeed.schedule.days='*'\nuci set librespeed.history.enabled=1\nuci commit librespeed\n`,
		);
		const before = await rpc.uci.getAll('librespeed');
		await login(page, 'network/librespeed');
		await expect(page.getByTestId('lspeed-ready')).toBeVisible();

		// The native object refuses what cannot be measured and names every link.
		expect(
			await rpc.client.call('librespeed', 'start', { interface: 'loopback' }),
		).toHaveProperty('error');
		expect((await rpc.client.call<Links>('librespeed', 'links')).links).toContain('wan');

		await tab('Settings');
		// Invalid text shows its error and is not staged.
		await field('main_server').fill('not-an-id');
		await expect(page.getByRole('alert').filter({ hasText: 'server number' })).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await field('main_server').fill('1');
		await field('main_server_list').fill(server.list);
		await field('main_scheme').selectOption('http');
		await field('history_path').fill(home + '/history.jsonl');
		await field('history_archive_path').fill(home + '/daily.jsonl');
		await field('schedule_enabled').check();
		await field('schedule-interval').selectOption('15m');
		await field('schedule-hours').fill('22-3');
		await expect(page.getByRole('alert').filter({ hasText: 'ascending range' })).toBeVisible();
		await field('schedule-hours').fill('0-23');
		for (const name of ['Monday', 'Friday', 'Saturday'])
			await day('lspeed-field-schedule-days', name).uncheck();

		// A second interface with its own weekly schedule; one per interface.
		await page.getByTestId('lspeed-extra-add').click();
		await page.getByTestId('lspeed-extra-interface').selectOption('wan');
		await page.getByTestId('lspeed-extra-done').click();
		await expect(
			page.getByRole('alert').filter({ hasText: 'already tests this interface' }),
		).toBeVisible();
		await page.getByTestId('lspeed-extra-interface').selectOption('wan6');
		await page.getByTestId('lspeed-extra-interval').selectOption('7d');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await page.getByTestId('lspeed-extra-done').click();
		await expect(page.getByTestId('lspeed-extra-editor')).toBeHidden();
		await expect(page.getByTestId('lspeed-extra').locator('tr[data-section]')).toContainText(
			'Weekly',
		);
		expect(await rpc.uci.getAll('librespeed')).toEqual(before);
		await apply();
		await expect.poll(async () => (await config()).schedules?.length).toBe(2);
		const applied = await config();
		expect(applied.schedule.cron).toContain('*/15 0-23 * * 0,2,3,4');
		expect(applied.schedule.next_runs).toHaveLength(3);
		const weekly = applied.schedules!.find((s) => s.interface === 'wan6')!;
		expect(weekly).toMatchObject({ interval: '7d', hours: '2-5' });
		expect(weekly.cron).toMatch(/^[0-9]+ [2-5] \* \* [0-6]/);
		expect((await rpc.uci.getAll('librespeed')).main?.nuci_preserved).toBe('yes');

		await tab('Test');
		await expect(page.getByTestId('lspeed-schedules')).toContainText('Every 15 minutes');
		await expect(page.getByTestId('lspeed-schedules')).toContainText('Weekly');
		await page.getByTestId('lspeed-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(async () => (await status()).pid ?? 0).toBeGreaterThan(1);
		const pid = (await status()).pid!;
		await expect(page.getByTestId('lspeed-start')).toHaveCount(0);
		await expect(page.getByTestId('lspeed-progress')).toBeVisible();
		await page.getByTestId('lspeed-stop').click();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(20000) })
			.toBe(false);
		ssh(`test ! -e /proc/${pid}\n! pidof librespeed-cli\n`);
		await expect(page.getByText('The last test was stopped')).toBeVisible();

		await page.getByTestId('lspeed-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect
			.poll(async () => (await status()).running, { timeout: slow(180000) })
			.toBe(false);
		expect((await status()).last_error ?? '').toBe('');
		const measured = await result();
		expect(measured.download_mbps).toBeGreaterThan(0);
		expect(measured.upload_mbps).toBeGreaterThan(0);
		expect(measured.interface).toBe('wan');
		expect(measured.server?.name).toBe('NuCI Local LibreSpeed');
		await expect(page.getByTestId('lspeed-result-download_mbps')).toContainText('bit/s');
		expect(
			(await history(Math.floor(Date.now() / 1000) - 3600)).entries.some(
				(e) => e.epoch === measured.finished,
			),
		).toBe(true);

		// Synthetic input exercises the real native history reader/aggregator, not a mocked API.
		ssh(
			`ucode - <<'UCODE'\nimport {readfile,writefile} from 'fs';\nlet path='${home}/history.jsonl',text=readfile(path)??'',now=time();\nfor(let i=0;i<60;i++)text+=sprintf('%J\\n',{epoch:now-i*10,timestamp:'Fixture',interface:i%4?'wan':'wan6',server:{name:'Fixture'},download_mbps:10+i,upload_mbps:5+i,ping_ms:1+i,jitter_ms:0.1});\nfor(let i=1;i<=3;i++)text+=sprintf('%J\\n',{epoch:now-86400*2+i,interface:'wan',server:{name:'Fixture'},download_mbps:i*10,upload_mbps:i*5,ping_ms:i,jitter_ms:i/10});\nwritefile(path,text);\nUCODE\n/usr/libexec/librespeed-aggregate\n`,
		);
		await tab('History');
		await page.getByTestId('lspeed-range').selectOption('86400');
		await expect(page.getByTestId('lspeed-history-table')).toContainText('Fixture');
		await expect(page.getByTestId('lspeed-speed-chart')).toBeVisible();
		await expect(page.getByTestId('lspeed-latency-chart')).toBeVisible();
		await page.getByTestId('lspeed-server-filter').selectOption('Fixture');
		await page.getByTestId('lspeed-next').click();
		await expect(page.getByTestId('lspeed-page')).toHaveText('Page 2 of 3');
		await expect(page.getByTestId('lspeed-prev')).toBeEnabled();
		await page.getByTestId('lspeed-interface-filter').selectOption('wan6');
		await expect(page.getByTestId('lspeed-page')).toHaveCount(0);
		await page.getByTestId('lspeed-range').selectOption('0');
		await expect(page.getByText('Averages per completed day')).toBeVisible();
		const daily = await history();
		expect(daily.resolution).toBe('1d');
		expect(daily.entries[0]).toMatchObject({
			interface: 'wan',
			samples: 3,
			download_mbps: 20,
			download_mbps_min: 10,
			download_mbps_max: 30,
		});
		await expect(page.getByTestId('lspeed-history-table')).toContainText('20 Mbit/s');

		await tab('Settings');
		await page.getByTestId('lspeed-extra').getByRole('button', { name: 'Delete wan6' }).click();
		await field('schedule_enabled').uncheck();
		await field('history_enabled').uncheck();
		await apply();
		await expect.poll(async () => (await config()).schedule.enabled).toBe(false);
		expect((await config()).schedules).toEqual([]);
		expect((await config()).history.enabled).toBe(false);
		expect((await rpc.uci.getAll('librespeed')).history?.archive_path).toBe(
			home + '/daily.jsonl',
		);
		ssh(
			`! grep -q /usr/libexec/librespeed- /etc/crontabs/root\nsha256sum -c '${home}/core.sha'\n`,
		);
	} finally {
		await rpc.client.call('librespeed', 'stop').catch(() => {});
		await expect.poll(async () => (await status()).running).toBe(false);
		server.close();
		ssh(
			`set -e\nif test -f '${home}/config';then cp -p '${home}/config' /etc/config/librespeed;fi\n/etc/init.d/librespeed start >/dev/null\nif test -f '${home}/crontab';then cp -p '${home}/crontab' /etc/crontabs/root;else rm -f /etc/crontabs/root;fi\n/etc/init.d/cron restart >/dev/null\nrm -rf /tmp/librespeed\nif test -d '${home}/state';then cp -pr '${home}/state' /tmp/librespeed;fi\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'librespeed',
	route: 'network/librespeed',
	username: 'nucivlspeed',
	ready: 'lspeed-ready',
	readonlyControls: ['lspeed-start'],
	control: { object: 'librespeed', method: 'start', args: {} },
	extraDenied: [{ object: 'librespeed', method: 'stop', args: {} }],
	config: { name: 'librespeed', section: 'main', option: 'server', value: 'denied' },
});

test('LibreSpeed: read-only settings', async ({ page }) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const username = 'nucivlsconfig',
		password = 'NuCI-viewer-settings-test-1';
	await rpc.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-librespeed'],
		write: [],
	});
	try {
		await loginAs(page, username, password, 'network/librespeed');
		await expect(page.getByTestId('lspeed-ready')).toBeVisible();
		await page.getByRole('tab', { name: 'Settings', exact: true }).click();
		await expect(page.getByTestId('lspeed-field-main_server')).toBeVisible();
		expect(await page.getByTestId('lspeed-field-main_server').isEditable()).toBe(false);
		await expect(page.getByTestId('lspeed-field-schedule_enabled')).toBeDisabled();
		await expect(page.getByTestId('lspeed-extra-add')).toHaveCount(0);
	} finally {
		await rpc.nuci.users.delete(username);
		await rpc.session.logout();
	}
});
