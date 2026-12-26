// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-irqbalance/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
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
test('irqbalance: staged native settings, real CPU/IRQ exclusions and affinity changes', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_STORAGE_TRACE, 'Requires the owned two-CPU storage VM.');
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.irqbalance', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-irqbalance-' + Date.now();
	await stopService(rpc, 'nuci.irqbalance');
	expect(initial.cpus).toEqual([0, 1]);
	expect(initial.rows.find((r) => r.id === 46)?.name).toContain('virtio0');
	expect(initial.rows.find((r) => r.id === 47)?.name).toContain('virtio1');
	async function run(action: string) {
		await rpc.client.call('nuci.irqbalance', 'service', { action });
		await expect.poll(async () => (await status()).job.running).toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('irqbalance-running')).toBeVisible();
	}
	const affinity = async (id: number) => (await status()).rows.find((r) => r.id === id)?.affinity;
	try {
		ssh(
			`set -e\ntest "$(cat /sys/block/sda/size)" = 32768\ncase "$(cat /sys/block/sda/device/model)" in 'QEMU HARDDISK'*) ;; *) exit 1 ;; esac\numask 077\nmkdir -m 700 '${home}' '${home}/affinity'\ncp -p /etc/config/irqbalance '${home}/original-config'\nfor path in /proc/irq/[0-9]*/smp_affinity; do irq="$(basename "$(dirname "$path")")"; cat "$path" > '${home}/affinity/'"$irq"; done\nfor config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'\necho 0 > /proc/irq/46/smp_affinity_list\necho 0 > /proc/irq/47/smp_affinity_list\n`,
		);
		const before = await rpc.uci.getAll('irqbalance');
		await login(page, 'services/irqbalance');
		await expect(page.getByTestId('irqbalance-running')).toBeVisible();
		await expect(page.getByTestId('irqbalance-snapshot')).toContainText('CPU1');
		await expect(page.getByTestId('irqbalance-row-46')).toContainText('virtio0');
		await expect(page.getByTestId('irqbalance-start')).toBeDisabled();
		await page.getByTestId('irqbalance-enabled').check();
		await page.getByTestId('irqbalance-cache').fill('0');
		await expect(
			page.getByText('Enter an integer from 1 to 2,147,483,647.', { exact: true }),
		).toBeVisible();
		await page.getByTestId('irqbalance-cache').fill('1');
		await page.getByTestId('irqbalance-interval').fill('1');
		await page.getByTestId('irqbalance-cpus').fill('0,1');
		await expect(
			page.getByText('At least one online CPU must remain available.', { exact: true }),
		).toBeVisible();
		await page.getByTestId('irqbalance-cpus').fill('0');
		await page.getByLabel('New entry for Excluded IRQs', { exact: true }).fill('46');
		await page
			.getByRole('group', { name: 'Excluded IRQs', exact: true })
			.getByRole('button', { name: 'Add entry', exact: true })
			.click();
		await page.getByTestId('irqbalance-debug').check();
		expect(await rpc.uci.getAll('irqbalance')).toEqual(before);
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await apply();
		expect((await status()).running).toBe(false);
		await page.getByTestId('irqbalance-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(() => affinity(47), { timeout: slow(20000) }).toBe('1');
		expect(await affinity(46)).toBe('0');
		await expect(page.getByTestId('irqbalance-row-47')).toContainText('1');
		const firstPid = (await status()).pid;
		await page.getByTestId('irqbalance-cpus').fill('1');
		await page.getByRole('button', { name: 'Remove 46', exact: true }).click();
		await page.getByTestId('irqbalance-interval').fill('2');
		await apply();
		await expect.poll(async () => (await status()).pid).not.toBe(firstPid);
		await expect.poll(() => affinity(47), { timeout: slow(20000) }).toBe('0');
		// The page offers one of enable / disable: start from a known state.
		await run('disable');
		await page.getByTestId('irqbalance-enable').click();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('irqbalance-disable').click();
		await expect.poll(async () => (await status()).boot).toBe(false);
		await run('stop');
		await expect.poll(async () => (await status()).running).toBe(false);
		await page.getByTestId('irqbalance-interval').fill('3');
		await apply();
		expect((await status()).running).toBe(false);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		ssh(
			`set -e\ni=0; while pidof irqbalance >/dev/null; do i=$((i+1)); test "$i" -le 10; sleep 1; done\nif test -f '${home}/original-config'; then cp -p '${home}/original-config' /etc/config/irqbalance; fi\nfor path in '${home}/affinity/'[0-9]*; do test -f "$path" || continue; irq="$(basename "$path")"; (cat "$path" > /proc/irq/"$irq"/smp_affinity) 2>/dev/null || true; test "$(cat /proc/irq/"$irq"/smp_affinity)" = "$(cat "$path")"; done\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'irqbalance',
	route: 'services/irqbalance',
	username: 'nucivirqbal',
	ready: 'irqbalance-running',
	readonlyControls: [
		'irqbalance-start',
		'irqbalance-stop',
		'irqbalance-enable',
		'irqbalance-disable',
		'irqbalance-enabled',
		'irqbalance-debug',
	],
	control: { object: 'nuci.irqbalance', method: 'service', args: { action: 'restart' } },
	config: { name: 'irqbalance', section: 'irqbalance', option: 'enabled', value: '1' },
});
