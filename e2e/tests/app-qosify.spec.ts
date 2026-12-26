// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-qosify/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';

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

test('Qosify: staged defaults/class/interface, live eBPF map dump, rules file editor and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.qosify', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-qosify-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('qosify-ready')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/qosify '${home}/config'
cp -p /etc/qosify/00-defaults.conf '${home}/rules'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/qosify stop >/dev/null 2>&1 || true
uci set qosify.@defaults[0].nuci_unknown='preserved'
uci commit qosify
`);

		await login(page, 'network/qosify');
		await expect(page.getByTestId('qosify-ready')).toBeVisible();

		// Shape the wan interface; a rate without a unit would mean bits per second.
		const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
		await page.locator('[data-section="wan"]').getByRole('button', { name: /^Edit/ }).click();
		await page.getByTestId('qosify-interface-enabled').check();
		await page.getByTestId('qosify-interface-down').fill('200');
		await page.getByTestId('qosify-interfaces-done').click();
		await expect(page.getByTestId('qosify-interfaces-editor')).toContainText(
			'Enter a rate with its unit',
		);
		await page.getByTestId('qosify-interface-down').fill('200mbit');
		await page.getByTestId('qosify-interface-overhead').selectOption('manual');
		await page.getByTestId('qosify-interface-overhead-bytes').fill('38');
		await page.getByTestId('qosify-interfaces-done').click();
		await expect(page.getByTestId('qosify-interfaces')).toContainText('200mbit');

		// Defaults, and a class of its own.
		await tab('Classes');
		await page.getByTestId('qosify-prio-len').fill('600');
		await page.getByTestId('qosify-classes-add').click();
		await page.getByTestId('qosify-classes-name').fill('gaming');
		await page.getByTestId('qosify-class-in').selectOption('CS4');
		await page.getByTestId('qosify-class-out').selectOption('CS4');
		await page.getByTestId('qosify-classes-done').click();
		await expect(page.getByTestId('qosify-classes')).toContainText('gaming');

		await apply();

		// Edit Rules file and save.
		await tab('Rules');
		const editor = page.getByTestId('qosify-rules-editor');
		await expect(editor).toHaveValue(/tcp:53/);
		const before = await editor.inputValue();
		// qosify skips a rule whose class it does not know: say so instead of saving it.
		await editor.fill(before + '\nudp:3074\tgamnig\n');
		await page.getByTestId('qosify-rules-save').click();
		await expect(page.getByText('there is no class “gamnig”')).toBeVisible();
		expect(await ssh('cat /etc/qosify/00-defaults.conf')).toBe(before);
		await editor.fill(before + '\nudp:3074\tgaming\n');
		await page.getByTestId('qosify-rules-save').click();
		await expect(editor).toHaveValue(/udp:3074/);

		// Start qosify and verify live eBPF map dump contains udp_port 3074 -> gaming.
		await page.getByTestId('qosify-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('qosify-running')).toContainText('Running');

		await tab('Activity');
		await expect(page.getByTestId('qosify-map')).toContainText('3074', {
			timeout: slow(20000),
		});
		await expect(page.getByTestId('qosify-map')).toContainText('gaming');
		await expect(page.getByTestId('qosify-stats')).toContainText('gaming');
		await expect(page.getByTestId('qosify-shaped')).toContainText('Active');
		expect(await ssh('tc qdisc show dev ifb-eth1')).toMatch(
			/qdisc cake .*bandwidth 200Mbit .*overhead 38/,
		);

		// A class that a loaded rule uses stays.
		await tab('Classes');
		await page
			.locator('[data-section="gaming"]')
			.getByRole('button', { name: /^Delete/ })
			.click();
		await expect(page.getByText('loaded rules use this class')).toBeVisible();
		await page.keyboard.press('Escape');

		const check = await ssh(`set -eu
[ "$(uci get qosify.@defaults[0].nuci_unknown)" = "preserved" ]
[ "$(uci get qosify.@defaults[0].prio_max_avg_pkt_len)" = "600" ]
[ "$(uci get qosify.gaming.ingress)" = "CS4" ]
grep -q 'udp:3074' /etc/qosify/00-defaults.conf
echo "QOSIFY_OK"
`);
		expect(check).toContain('QOSIFY_OK');

		// Boot enable/disable and stop controls.
		await page.getByTestId('qosify-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('qosify-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('qosify-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/qosify stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/qosify; fi
if [ -f '${home}/rules' ]; then cp -p '${home}/rules' /etc/qosify/00-defaults.conf; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/qosify ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/qosify start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'qosify',
	route: 'network/qosify',
	username: 'nuciqosifyview',
	ready: 'qosify-ready',
	readonlyControls: ['qosify-start', 'qosify-stop', 'qosify-restart', 'qosify-interfaces-add'],
	control: { object: 'nuci.qosify', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{ object: 'nuci.qosify', method: 'write_rules', args: { content: 'tcp:53 voice\n' } },
	],
	config: {
		name: 'qosify',
		section: '@defaults[0]',
		option: 'prio_max_avg_pkt_len',
		value: '500',
	},
});
