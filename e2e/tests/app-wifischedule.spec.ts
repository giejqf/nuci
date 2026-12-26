// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WifiScheduleStatus } from '../../apps/nuci-app-wifischedule/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
const execFileAsync = promisify(execFile);

async function ssh(script: string): Promise<string> {
	const child = execFileAsync(
		'bash',
		[
			'-c',
			`. tools/qemu/common.sh\nNUCI_SSH_PORT=${Number(process.env.NUCI_SSH_PORT ?? 2222)}\nlab_ssh 'sh -s'`,
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			encoding: 'utf8',
			timeout: 45000,
		},
	);
	child.child.stdin?.end(script);
	const { stdout } = await child;
	return stdout;
}

test('wifischedule: applying creates the cron entries, follows the time and brings the radios back when switched off', async ({
	page,
}) => {
	test.setTimeout(slow(180_000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await ssh('cat /etc/config/wifi_schedule');
	const wireless = await rpc.uci.getAll('wireless');
	const radios = Object.values(wireless).filter((s) => s['.type'] === 'wifi-device').length;
	const read = () => rpc.client.call<WifiScheduleStatus>('nuci.wifischedule', 'status');
	const apply = async () => {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(60_000) });
	};
	try {
		// Start without entries and switched off, whatever the lab has configured.
		await ssh(`
			while uci -q delete wifi_schedule.@entry[0]; do :; done
			uci set wifi_schedule.@global[0].enabled=0
			uci commit wifi_schedule
			/usr/bin/wifi_schedule.sh cron >/dev/null 2>&1 || true
		`);
		await login(page, 'network/wifischedule');
		await expect(page.getByTestId('wifischedule-enabled')).not.toBeChecked();
		await expect(page.getByTestId('wifischedule-none')).toHaveCount(0);

		// An entry that only turns Wi-Fi off: the result does not depend on the clock.
		await page.getByTestId('wifischedule-entry-add').click();
		await page.getByTestId('wifischedule-entry-name').fill('e2e_off');
		await page.getByTestId('wifischedule-entry-start').fill('6:00');
		await page.getByTestId('wifischedule-entry-done').click();
		await expect(page.getByText('Enter a time as HH:MM')).toBeVisible();
		await page.getByTestId('wifischedule-entry-start').fill('03:00');
		await page.getByTestId('wifischedule-entry-stop').fill('02:00');
		await expect(page.getByTestId('wifischedule-entry-note')).toContainText('02:00');
		await page.getByTestId('wifischedule-entry-stop').fill('03:00');
		await page.getByTestId('wifischedule-entry-force').check();
		await page.getByTestId('wifischedule-entry-days').getByLabel('Sun').uncheck();
		await page.getByTestId('wifischedule-entry-done').click();
		await expect(page.locator('[data-section="e2e_off"]')).toContainText('Never');

		await page.getByTestId('wifischedule-enabled').check();
		await apply();
		const line =
			'00 03 * * Mon,Tue,Wed,Thu,Fri,Sat /usr/bin/wifi_schedule.sh forcestop e2e_off';
		await expect(page.getByTestId('wifischedule-cron-list')).toContainText(line, {
			timeout: slow(20_000),
		});
		expect((await read()).cron_entries).toEqual([line]);
		expect(await ssh('cat /etc/crontabs/root')).toContain(line);
		if (radios) {
			await expect
				.poll(async () => (await read()).radios.on, { timeout: slow(20_000) })
				.toBe(0);
			await expect(page.getByTestId('wifischedule-radios')).toHaveText('Wi-Fi off');
		}

		await page.getByTestId('wifischedule-enabled').uncheck();
		await apply();
		await expect
			.poll(async () => (await read()).cron_entries.length, { timeout: slow(20_000) })
			.toBe(0);
		if (radios) {
			await expect
				.poll(async () => (await read()).radios, { timeout: slow(20_000) })
				.toEqual({ total: radios, on: radios });

			// Turning Wi-Fi off by hand asks first.
			await page.getByTestId('wifischedule-off').click();
			await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
			expect((await read()).radios.on).toBe(radios);
			await page.getByTestId('wifischedule-off').click();
			await page.getByTestId('wifischedule-confirm-off').click();
			await expect
				.poll(async () => (await read()).radios.on, { timeout: slow(30_000) })
				.toBe(0);
			await page.getByTestId('wifischedule-on').click();
			await expect
				.poll(async () => (await read()).radios.on, { timeout: slow(30_000) })
				.toBe(radios);
		}
		for (const op of ['cron\nstart', 'startup', ''])
			await expect(rpc.client.call('nuci.wifischedule', 'action', { op })).rejects.toThrow();
	} finally {
		await ssh(`
			cat <<'EOF_UCI' > /etc/config/wifi_schedule
${before}EOF_UCI
			/usr/bin/wifi_schedule.sh cron >/dev/null 2>&1 || true
			rm -f /var/run/nuci-wifischedule.radios
		`);
		await restoreConfig(rpc, 'wireless', wireless);
		if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'wifischedule',
	route: 'network/wifischedule',
	username: 'nuciwifischeduleview',
	ready: 'wifischedule-enabled',
	control: {
		object: 'nuci.wifischedule',
		method: 'action',
		args: { op: 'cron' },
	},
});
