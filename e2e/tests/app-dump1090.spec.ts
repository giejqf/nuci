// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-dump1090/src/api';
import { appChecks } from '../lib/app-coverage';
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
test('dump1090: staged settings decode real ADS-B streams, reload ports and run isolated instances', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.dump1090', 'status'),
		receiver = async () => (await status()).instances.find((i) => i.name === 'main'),
		before = await rpc.uci.getAll('dump1090'),
		initial = await status(),
		home = '/tmp/nuci-e2e-d1090-' + Date.now(),
		port = 49101;
	async function action(action: string) {
		await rpc.client.call('nuci.dump1090', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	const pid = () =>
		ssh(
			'ubus call service list \'{"name":"nuci-dump1090"}\' | jsonfilter -e \'@["nuci-dump1090"].instances.instance1.pid\'\n',
		).trim();
	const field = (key: string) => page.getByTestId(`d1090-field-${key}`);
	const edit = (name: string) =>
		page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
	const frame = '8D40621D58C382D690C8AC2863A7',
		odd = '8D40621D58C386435CC412692AD6';
	function send(inputPort: number, position = false) {
		if (position)
			ssh(
				`set -e\nfor hex in ${frame} ${odd} ${frame} ${odd}; do printf '*%s;\\n' "$hex" | /usr/bin/ncat --send-only -w 1 127.0.0.1 ${inputPort}; sleep 3; done\n`,
			);
		else
			ssh(
				`set -e\nprintf '*${frame};\\n*${frame};\\n' | /usr/bin/ncat --send-only -w 1 127.0.0.1 ${inputPort}\n`,
			);
	}
	try {
		await action('stop');
		await rpc.uci.set('dump1090', 'main', {
			disabled: '1',
			respawn: '0',
			net_only: '1',
			net_bind_address: '127.0.0.1',
			net_ri_port: '0',
			net_ro_port: '0',
			net_sbs_port: '0',
			net_bi_port: '0',
			net_bo_port: '0',
		});
		await rpc.uci.apply(false);
		ssh(`set -e\numask 077\nmkdir -m 700 '${home}'\n`);
		await login(page, 'services/dump1090');
		await expect(page.getByTestId('d1090-running')).toContainText('Stopped');
		await expect(page.getByTestId('d1090-start')).toBeDisabled();
		await page.getByRole('tab', { name: 'Receivers' }).click();
		await edit('main');
		await field('disabled').check();
		await field('net_only').uncheck();
		await expect(field('gain')).toBeVisible();
		await field('net_only').check();
		await expect(field('gain')).toHaveCount(0);
		await field('lat').fill('952');
		await page.getByTestId('d1090-receivers-done').click();
		await expect(page.getByTestId('d1090-receivers-editor')).toContainText('out of range');
		await field('lat').fill('52');
		await field('lon').fill('4');
		await field('net_bind_address').fill('127.0.0.1');
		await field('net_ri_port').fill(String(port));
		await field('net_ro_port').fill(String(port + 1));
		await field('write_json').fill(home + '/main');
		await field('write_json_every').fill('0.5');
		await page.getByTestId('d1090-receivers-done').click();
		expect(await rpc.uci.get('dump1090', 'main', 'disabled')).toBe('1');
		expect(await rpc.uci.get('dump1090', 'main', 'net_ri_port')).toBe('0');
		await apply();
		expect((await status()).running).toBe(false);
		await page.getByTestId('d1090-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(async () => (await receiver())?.available).toBe(true);
		const firstPid = pid();
		expect(firstPid).toMatch(/^\d+$/);
		ssh(
			`set -e\n/usr/libexec/nuci/run-job d1090-output /usr/bin/timeout 25 /bin/sh -c '/usr/bin/ncat --recv-only --idle-timeout 20 -w 2 127.0.0.1 ${port + 1} >"${home}/raw.log"'\n`,
		);
		send(port, true);
		await expect
			.poll(
				async () => (await receiver())?.aircraft.find((a) => a.hex === '40621d')?.altitude,
			)
			.toBe(38000);
		const main = (await receiver())!,
			aircraft = main.aircraft.find((a) => a.hex === '40621d')!;
		expect(main.receiver?.version).toBe('10.2');
		expect(aircraft.lat).toBeCloseTo(52.26578, 2);
		expect(aircraft.lon).toBeCloseTo(3.938913, 2);
		expect(aircraft.messages).toBeGreaterThanOrEqual(4);
		await page.getByRole('tab', { name: 'Aircraft' }).click();
		await expect(page.getByTestId('d1090-main-aircraft')).toContainText('40621d');
		await expect(page.getByTestId('d1090-main-aircraft')).toContainText('38,000');
		expect(ssh(`cat '${home}/raw.log'\n`).toLowerCase()).toContain(frame.toLowerCase());
		const instances = JSON.parse(
			ssh('ubus call service list \'{"name":"nuci-dump1090"}\'\n'),
		) as Record<string, { instances: Record<string, { command: string[] }> }>;
		const command = Object.values(instances['nuci-dump1090']!.instances)[0]!.command;
		expect(command).not.toContain('--html-dir');
		expect(command).toContain('--net-only');
		await page.getByRole('tab', { name: 'Receivers' }).click();
		await edit('main');
		await field('net_ri_port').fill(String(port + 10));
		await page.getByTestId('d1090-receivers-done').click();
		expect(await rpc.uci.get('dump1090', 'main', 'net_ri_port')).toBe(String(port));
		await apply();
		await expect.poll(pid).not.toBe(firstPid);
		await expect
			.poll(() =>
				ssh(
					`if printf '*${frame};\\n' | /usr/bin/ncat --send-only -w 1 127.0.0.1 ${port} 2>/dev/null; then echo open; else echo closed; fi\n`,
				).trim(),
			)
			.toBe('closed');
		send(port + 10);
		await expect
			.poll(async () => (await receiver())?.aircraft.some((a) => a.hex === '40621d'))
			.toBe(true);
		await page.getByTestId('d1090-receivers-add').click();
		await expect(page.getByTestId('d1090-receivers-name')).toHaveValue('receiver1');
		await field('write_json').fill(home + '/main/inner');
		await page.getByTestId('d1090-receivers-done').click();
		await expect(page.getByText('Another receiver already uses this directory.')).toBeVisible();
		await field('write_json').fill(home + '/secondary');
		await page.getByTestId('d1090-receivers-done').click();
		await apply();
		await expect.poll(async () => (await status()).running_instances).toBe(2);
		await expect
			.poll(
				async () =>
					(await status()).instances.find((i) => i.name === 'receiver1')?.available,
			)
			.toBe(true);
		await page.getByRole('button', { name: 'Delete receiver1' }).click();
		await apply();
		await expect.poll(async () => (await status()).running_instances).toBe(1);
		expect(await rpc.uci.getAll('dump1090')).not.toHaveProperty('receiver1');
		for (const boot of [!initial.boot, initial.boot]) {
			await page.getByTestId(boot ? 'd1090-enable' : 'd1090-disable').click();
			await expect.poll(async () => (await status()).boot).toBe(boot);
		}
		await page.getByRole('tab', { name: 'Log' }).click();
		await expect(page.getByTestId('d1090-log')).toContainText('Net-only mode');
		await page.getByRole('tab', { name: 'Receivers' }).click();
		await page.getByRole('button', { name: 'Delete main' }).click();
		await apply();
		await expect.poll(async () => (await status()).running).toBe(false);
		// Only receivers the lab already had are left.
		const others = initial.instances.map((i) => i.name).filter((name) => name !== 'main');
		expect((await status()).instances.map((i) => i.name)).toEqual(others);
	} finally {
		await action('stop').catch(() => {});
		await restoreConfig(rpc, 'dump1090', before);
		await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		if (initial.running) await action('start');
		ssh(`rm -rf '${home}'\n`);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'dump1090',
	route: 'services/dump1090',
	username: 'nucivd1090',
	ready: 'd1090-running',
	control: { object: 'nuci.dump1090', method: 'service', args: { action: 'restart' } },
	config: { name: 'dump1090', section: 'main', option: 'gain', value: '1' },
});
