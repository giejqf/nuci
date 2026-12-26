// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-pagekitec/src/api';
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

test('PageKite: staged kite configuration, running daemon with secret redaction and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.pagekitec', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-pagekitec-' + Date.now();
	// The client looks for the public PageKite relays: keep the test on the router.
	const fence = 'nuci_e2e_pagekitec';

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/pagekitec '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/pagekitec stop >/dev/null 2>&1 || true
for key in kitename kitesecret static simple_http simple_ssh simple_ws; do uci -q delete pagekitec.pagekitec.$key || true; done
uci set pagekitec.pagekitec.nuci_unknown='preserved'
uci commit pagekitec
nft -f - <<'NFT'
table inet ${fence} {
	chain output {
		type filter hook output priority -150;
		oifname != "lo" ct state new meta l4proto { tcp, udp } counter reject
	}
}
NFT
`);

		await login(page, 'services/pagekitec');
		// Without a kite the native client exits at once, so it cannot be started.
		await expect(page.getByTestId('pagekitec-incomplete')).toBeVisible();
		await expect(page.getByTestId('pagekitec-start')).toBeDisabled();

		await page.getByTestId('pagekitec-kitename').fill('nuci-lab.pagekite.me');
		await page.getByTestId('pagekitec-kitesecret').fill('nuci-kite-secret-42');
		await page.getByTestId('pagekitec-simple-http').check();
		await page.getByTestId('pagekitec-simple-ws').fill('8083');

		await apply();

		await page.getByTestId('pagekitec-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('pagekitec-running')).toContainText('Running');
		await expect(page.getByTestId('pagekitec-incomplete')).toHaveCount(0);

		// The state comes from the summary file of the running process.
		await expect
			.poll(async () => (await status()).runtime?.state, { timeout: slow(30000) })
			.toMatch(/^(startup|connecting|updating_dns|problems|no_network)$/);
		await expect(page.getByTestId('pagekitec-runtime')).toBeVisible();

		const st = await status();
		expect(JSON.stringify(st)).not.toContain('nuci-kite-secret-42');

		const check = await ssh(`set -eu
[ "$(uci get pagekitec.pagekitec.nuci_unknown)" = "preserved" ]
[ "$(uci get pagekitec.pagekitec.kitename)" = "nuci-lab.pagekite.me" ]
[ "$(uci get pagekitec.pagekitec.simple_http)" = "1" ]
[ "$(uci get pagekitec.pagekitec.simple_ws)" = "8083" ]
echo "PAGEKITEC_OK"
`);
		expect(check).toContain('PAGEKITEC_OK');

		// The page offers the action that changes the state: both, from either one.
		for (let i = 0; i < 2; i++) {
			const enabled = (await status()).enabled;
			await page.getByTestId(enabled ? 'pagekitec-disable' : 'pagekitec-enable').click();
			await waitJob();
			await expect.poll(async () => (await status()).enabled).toBe(!enabled);
		}
		await page.getByTestId('pagekitec-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/pagekitec stop >/dev/null 2>&1 || true
nft delete table inet ${fence} 2>/dev/null || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/pagekitec; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/pagekitec ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/pagekitec start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'pagekitec',
	route: 'services/pagekitec',
	username: 'nucipagekiteview',
	ready: 'pagekitec-running',
	control: { object: 'nuci.pagekitec', method: 'service', args: { action: 'restart' } },
	config: { name: 'pagekitec', section: 'pagekitec', option: 'simple_http', value: '1' },
});
