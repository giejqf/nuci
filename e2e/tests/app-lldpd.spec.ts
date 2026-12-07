// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import { value, type Status } from '../../apps/nuci-app-lldpd/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login, loginAs } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function ssh(script: string) {
	return execFileSync(
		'bash',
		[
			'-c',
			`. tools/qemu/common.sh\nNUCI_SSH_PORT=${Number(process.env.NUCI_SSH_PORT ?? 2222)}\nlab_ssh 'sh -s'`,
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: script,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
test('LLDP: real native peer, staged settings and custom TLVs, counters and service/boot controls', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_LLDPD_LAB, 'Requires lldpd-lab.sh peer.');
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.lldpd', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-lldpd-' + Date.now();
	async function run(action: string) {
		await rpc.client.call('nuci.lldpd', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
		if (['start', 'restart', 'stop'].includes(action))
			await expect.poll(async () => (await status()).running).toBe(action !== 'stop');
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('lldp-ready')).toBeVisible();
	}
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/lldpd '${home}/config'\ntest -S /tmp/nuci-lldpd-lab/peer.socket\nfor c in network firewall dhcp uhttpd;do sha256sum "/etc/config/$c";done > '${home}/core.sha'\nuci set lldpd.config.nuci_unknown=preserved\nuci commit lldpd\n`,
		);
		await login(page, 'network/lldp');
		await expect(page.getByTestId('lldp-ready')).toBeVisible();
		const before = await rpc.uci.getAll('lldpd');
		await page.getByRole('tab', { name: 'Settings', exact: true }).click();
		await page.getByTestId('lldp-edit-general').click();
		await page.getByTestId('lldp-field-lldp_hostname').fill('Cancelled LLDP Name');
		await page.getByTestId('lldp-cancel').click();
		expect(await rpc.uci.getAll('lldpd')).toEqual(before);
		await page.getByTestId('lldp-edit-general').click();
		await page.getByTestId('lldp-field-lldp_hostname').fill('NuCI LLDP Router');
		await page.getByTestId('lldp-field-interface').fill('nuci-lld-left');
		await page.getByTestId('lldp-field-cid_interface').fill('nuci-lld-left');
		await page.getByTestId('lldp-field-lldp_tx_interval').fill('0');
		await page.getByTestId('lldp-done').click();
		await expect(
			page.getByRole('alert').filter({ hasText: 'Transmit interval' }),
		).toBeVisible();
		await page.getByTestId('lldp-field-lldp_tx_interval').fill('1');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await page.getByTestId('lldp-done').click();
		expect(await rpc.uci.getAll('lldpd')).toEqual(before);
		await apply();
		if (!(await status()).running) await run('start');
		await expect
			.poll(async () => JSON.stringify((await status()).neighbors), { timeout: slow(45000) })
			.toContain('NuCI LLDP Peer');
		await page.getByRole('tab', { name: 'Neighbors', exact: true }).click();
		await expect(page.getByTestId('lldp-neighbors')).toContainText('NuCI LLDP Peer');
		await page.getByTestId('lldp-search').fill('absent-neighbor');
		await expect(page.getByTestId('lldp-neighbors')).not.toContainText('NuCI LLDP Peer');
		await page.getByTestId('lldp-search').fill('');
		await page.getByTestId('lldp-neighbor-0').click();
		await expect(page.getByTestId('lldp-details')).toContainText('Isolated native LLDP peer');
		await page.getByRole('button', { name: 'Close', exact: true }).click();
		await expect
			.poll(async () =>
				Number(
					value(
						(await status()).statistics.find((v) => v.name === 'nuci-lld-left') ?? {},
						'rx',
					),
				),
			)
			.toBeGreaterThan(0);
		await page.getByRole('tab', { name: 'Interface statistics', exact: true }).click();
		await expect(page.getByTestId('lldp-statistics')).toContainText('nuci-lld-left');
		await page.getByRole('tab', { name: 'Custom TLVs', exact: true }).click();
		await page.getByTestId('lldp-add-tlv').click();
		await page.getByTestId('lldp-tlv-ports').fill('nuci-lld-left');
		await page.getByTestId('lldp-tlv-value').fill('oui 00,11,22 subtype 999');
		await page.getByTestId('lldp-tlv-done').click();
		await expect(
			page.getByRole('alert').filter({ hasText: 'Native TLV expression' }),
		).toBeVisible();
		await page
			.getByTestId('lldp-tlv-value')
			.fill('replace oui 00,11,22 subtype 254 oui-info aa,bb,cc');
		await page.getByTestId('lldp-tlv-done').click();
		expect(
			Object.values(await rpc.uci.getAll('lldpd')).some((s) => s['.type'] === 'custom-tlv'),
		).toBe(false);
		await apply();
		await expect
			.poll(
				() =>
					ssh(
						'ip netns exec nuci-lld-right lldpcli -u /tmp/nuci-lldpd-lab/peer.socket -f json0 show neighbors details\n',
					),
				{ timeout: slow(30000) },
			)
			.toContain('NuCI LLDP Router');
		const peer = ssh(
			'ip netns exec nuci-lld-right lldpcli -u /tmp/nuci-lldpd-lab/peer.socket -f json0 show neighbors details\n',
		);
		expect(peer).toContain('00,11,22');
		expect(peer.toLowerCase()).toContain('aa,bb,cc');
		expect((await rpc.uci.getAll('lldpd')).config?.nuci_unknown).toBe('preserved');
		await run('stop');
		await run('disable');
		expect((await status()).boot).toBe(false);
		await run('enable');
		await run('start');
		expect((await status()).boot).toBe(true);
		await expect
			.poll(async () => JSON.stringify((await status()).neighbors), { timeout: slow(45000) })
			.toContain('NuCI LLDP Peer');
		const section = Object.values(await rpc.uci.getAll('lldpd')).find(
			(s) => s['.type'] === 'custom-tlv',
		)!;
		await page.reload();
		await expect(page.getByTestId('lldp-ready')).toBeVisible();
		await page.getByRole('tab', { name: 'Custom TLVs', exact: true }).click();
		await page.getByTestId('lldp-remove-' + section['.name']).click();
		await apply();
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		ssh(
			`set -e\nif test -f '${home}/config';then cp -p '${home}/config' /etc/config/lldpd;fi\nrm -rf '${home}'\n`,
		);
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		if (initial.running) await run('start');
		await rpc.session.logout();
	}
});
appChecks({
	id: 'lldpd',
	route: 'network/lldp',
	username: 'nucivlldp',
	ready: 'lldp-ready',
	readonlyControls: ['lldp-start', 'lldp-stop', 'lldp-restart', 'lldp-enable', 'lldp-disable'],
	control: { object: 'nuci.lldpd', method: 'service', args: { action: 'restart' } },
	config: { name: 'lldpd', section: 'config', option: 'lldp_hostname', value: 'denied' },
});
test('LLDP: read-only settings and custom-TLV dialogs', async ({ page }) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const username = 'nucivlldpcfg',
		password = 'NuCI-lldp-viewer-test-1';
	await rpc.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-lldpd'],
		write: [],
	});
	try {
		await loginAs(page, username, password, 'network/lldp');
		await expect(page.getByTestId('lldp-ready')).toBeVisible();
		await page.getByRole('tab', { name: 'Settings', exact: true }).click();
		await page.getByTestId('lldp-edit-general').click();
		await expect(page.getByTestId('lldp-field-lldp_hostname')).toHaveAttribute('readonly', '');
		await expect(page.getByTestId('lldp-field-readonly_mode')).toBeDisabled();
		await expect(page.getByTestId('lldp-done')).toBeDisabled();
		await page.getByTestId('lldp-cancel').click();
		await page.getByRole('tab', { name: 'Custom TLVs', exact: true }).click();
		await expect(page.getByTestId('lldp-add-tlv')).toBeDisabled();
	} finally {
		await rpc.nuci.users.delete(username);
		await rpc.session.logout();
	}
});
