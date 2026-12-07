// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status, Config, Entry, History } from '../../apps/nuci-app-librespeed/src/api';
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
test('LibreSpeed: native local measurement/stop, staged settings, cron, raw history and daily aggregation', async ({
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
	const home = '/tmp/nuci-e2e-librespeed-' + Date.now(),
		web = '/www/nuci-librespeed-test-servers.json';
	expect((await status()).running).toBe(false);
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('lspeed-ready')).toBeVisible();
	}
	async function settings() {
		await page.getByRole('tab', { name: 'Settings', exact: true }).click();
		await page.getByTestId('lspeed-edit').click();
		await expect(page.getByTestId('lspeed-editor')).toBeVisible();
	}
	async function done() {
		await page.getByTestId('lspeed-done').click();
		await expect(page.getByTestId('lspeed-editor')).toBeHidden();
	}
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/librespeed '${home}/config'\nif test -e /etc/crontabs/root;then cp -p /etc/crontabs/root '${home}/crontab';fi\nif test -d /tmp/librespeed;then cp -pr /tmp/librespeed '${home}/state';fi\nfor config in network wireless firewall dhcp uhttpd;do sha256sum "/etc/config/$config";done > '${home}/core.sha'\ntest ! -e '${web}'\ncat > '${web}' <<'JSON'\n[{"id":1,"name":"NuCI Local LibreSpeed","server":"http://127.0.0.1:8989/","dlURL":"garbage","ulURL":"empty","pingURL":"empty","getIpURL":"getIP"}]\nJSON\nchmod 644 '${web}'\nuci set librespeed.main.nuci_preserved=yes\nuci commit librespeed\n`,
		);
		const before = await rpc.uci.getAll('librespeed');
		await login(page, 'network/librespeed');
		await expect(page.getByTestId('lspeed-ready')).toBeVisible();
		await settings();
		await page.getByTestId('lspeed-field-main_server').fill('cancelled');
		await page.getByTestId('lspeed-cancel').click();
		expect(await rpc.uci.getAll('librespeed')).toEqual(before);
		await settings();
		await page.getByTestId('lspeed-field-main_interface').selectOption('loopback');
		await page.getByTestId('lspeed-field-main_server').fill('1');
		await page
			.getByTestId('lspeed-field-main_server_list')
			.fill('http://127.0.0.1/nuci-librespeed-test-servers.json');
		await page.getByTestId('lspeed-field-main_scheme').selectOption('http');
		await page.getByTestId('lspeed-field-history_path').fill(home + '/history.jsonl');
		await page.getByTestId('lspeed-field-history_archive_path').fill(home + '/daily.jsonl');
		await page.getByTestId('lspeed-field-schedule_enabled').check();
		await page.getByTestId('lspeed-field-schedule_interval').selectOption('15m');
		await page.getByTestId('lspeed-field-schedule_days').fill('0,2-4');
		await page.getByTestId('lspeed-field-schedule_hours').fill('22-3');
		await page.getByTestId('lspeed-done').click();
		await expect(page.getByRole('alert').filter({ hasText: 'Hour window' })).toBeVisible();
		await page.getByTestId('lspeed-field-schedule_hours').fill('0-23');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done();
		expect(await rpc.uci.getAll('librespeed')).toEqual(before);
		await apply();
		await expect.poll(async () => (await config()).schedule.enabled).toBe(true);
		expect((await config()).schedule.cron).toContain('*/15 0-23 * * 0,2-4');
		expect((await config()).schedule.next_runs).toHaveLength(3);
		expect((await rpc.uci.getAll('librespeed')).main?.nuci_preserved).toBe('yes');
		await page.getByRole('tab', { name: 'Test', exact: true }).click();
		await page.getByTestId('lspeed-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(async () => (await status()).pid ?? 0).toBeGreaterThan(1);
		const pid = (await status()).pid!;
		expect(pid).toBeGreaterThan(1);
		await expect(page.getByTestId('lspeed-start')).toBeDisabled();
		await page.getByTestId('lspeed-stop').click();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(20000) })
			.toBe(false);
		ssh(`test ! -e /proc/${pid}\n! pidof librespeed-cli\n`);
		await page.getByTestId('lspeed-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect
			.poll(async () => (await status()).running, { timeout: slow(180000) })
			.toBe(false);
		expect((await status()).last_error ?? '').toBe('');
		const measured = await result();
		expect(measured.download_mbps).toBeGreaterThan(0);
		expect(measured.upload_mbps).toBeGreaterThan(0);
		expect(measured.interface).toBe('loopback');
		expect(measured.server?.name).toBe('NuCI Local LibreSpeed');
		await expect(page.getByTestId('lspeed-result-download_mbps')).not.toContainText('—');
		expect(
			(await history(Math.floor(Date.now() / 1000) - 3600)).entries.some(
				(e) => e.epoch === measured.finished,
			),
		).toBe(true);
		// Synthetic input exercises the real native history reader/aggregator, not a mocked API.
		ssh(
			`ucode - <<'UCODE'\nimport {readfile,writefile} from 'fs';\nlet path='${home}/history.jsonl',text=readfile(path)??'',now=time();\nfor(let i=0;i<60;i++)text+=sprintf('%J\\n',{epoch:now-i*10,timestamp:'Fixture',interface:i%2?'lan':'loopback',server:{name:'Fixture'},download_mbps:10+i,upload_mbps:5+i,ping_ms:1+i,jitter_ms:0.1});\nfor(let i=1;i<=3;i++)text+=sprintf('%J\\n',{epoch:now-86400*2+i,interface:'loopback',server:{name:'Fixture'},download_mbps:i*10,upload_mbps:i*5,ping_ms:i,jitter_ms:i/10});\nwritefile(path,text);\nUCODE\n/usr/libexec/librespeed-aggregate\n`,
		);
		await page.getByRole('tab', { name: 'History', exact: true }).click();
		await page.getByTestId('lspeed-history-refresh').click();
		await expect(page.getByTestId('lspeed-history-table')).toContainText('Fixture');
		await expect(page.getByTestId('lspeed-speed-chart')).toBeVisible();
		await expect(page.getByTestId('lspeed-latency-chart')).toBeVisible();
		await page.getByTestId('lspeed-server-filter').selectOption('Fixture');
		await expect(page.getByTestId('lspeed-next')).toBeEnabled();
		await page.getByTestId('lspeed-next').click();
		await expect(page.getByTestId('lspeed-prev')).toBeEnabled();
		await page.getByTestId('lspeed-interface-filter').selectOption('lan');
		await expect(page.getByTestId('lspeed-next')).toBeDisabled();
		await page.getByTestId('lspeed-range').selectOption('0');
		await expect(page.getByTestId('lspeed-resolution')).toHaveText(
			'Daily archive (completed days)',
		);
		const daily = await history();
		expect(daily.resolution).toBe('1d');
		expect(daily.entries[0]).toMatchObject({
			download_mbps: 20,
			download_mbps_min: 10,
			download_mbps_max: 30,
		});
		await expect(page.getByTestId('lspeed-history-table')).toContainText('20');
		await settings();
		await page.getByTestId('lspeed-field-schedule_enabled').uncheck();
		await page.getByTestId('lspeed-field-history_enabled').uncheck();
		await done();
		await apply();
		await expect.poll(async () => (await config()).schedule.enabled).toBe(false);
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
		ssh(
			`set -e\nif test -f '${home}/config';then cp -p '${home}/config' /etc/config/librespeed;fi\n/etc/init.d/librespeed start >/dev/null\nif test -f '${home}/crontab';then cp -p '${home}/crontab' /etc/crontabs/root;else rm -f /etc/crontabs/root;fi\n/etc/init.d/cron restart >/dev/null\nrm -rf /tmp/librespeed\nif test -d '${home}/state';then cp -pr '${home}/state' /tmp/librespeed;fi\nrm -f '${web}'\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'librespeed',
	route: 'network/librespeed',
	username: 'nucivlspeed',
	ready: 'lspeed-ready',
	readonlyControls: ['lspeed-start', 'lspeed-stop'],
	control: { object: 'librespeed', method: 'start', args: {} },
	extraDenied: [{ object: 'librespeed', method: 'stop', args: {} }],
	config: { name: 'librespeed', section: 'main', option: 'server', value: 'denied' },
});

// The settings tab must also remain read-only when the measurement controls are hidden.
test('LibreSpeed: read-only settings dialog', async ({ page }) => {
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
		await page.getByTestId('lspeed-edit').click();
		expect(await page.getByTestId('lspeed-field-main_server').isEditable()).toBe(false);
		await expect(page.getByTestId('lspeed-field-schedule_enabled')).toBeDisabled();
		await expect(page.getByTestId('lspeed-done')).toBeDisabled();
	} finally {
		await rpc.nuci.users.delete(username);
		await rpc.session.logout();
	}
});
