// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { V2rayaStatus } from '../../apps/nuci-app-v2raya/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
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

/** Fetches the web interface on the router, waiting for the daemon to listen. */
const probe = (at: string) => `
	for i in $(seq 1 30); do
		wget -qO- http://${at}/ 2>/dev/null && exit 0
		sleep 1
	done
	exit 1
`;

/** v2rayA's page, or its notice while it downloads geodata after the first start. */
const WEB = /<title>v2rayA<\/title>|missing geoip\.dat/;

test('v2raya: enable, start and reach the web interface at the applied address', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/v2raya');
	const wasEnabled = (await ssh('/etc/init.d/v2raya enabled && echo yes || echo no')).trim();
	try {
		await ssh(`
			/etc/init.d/v2raya stop >/dev/null 2>&1 || true
			uci set v2raya.config.enabled=0
			uci commit v2raya
		`);

		await login(page, 'services/v2raya');
		// The init script starts nothing while v2rayA is switched off.
		await expect(page.getByTestId('v2raya-off')).toBeVisible();
		await expect(page.getByTestId('v2raya-start')).toBeDisabled();

		await page.getByTestId('v2raya-enabled').check();
		const address = page.getByTestId('v2raya-address');
		await address.fill('127.0.0.1');
		await address.blur();
		await expect(page.getByText('Enter an address and a port')).toBeVisible();
		await address.fill('127.0.0.1:2018');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 30000 });

		await page.getByTestId('v2raya-start').click();
		await expect(page.getByTestId('v2raya-stop')).toBeEnabled({ timeout: 20000 });
		const st = await rpc.client.call<V2rayaStatus>('nuci.v2raya', 'status');
		expect(st.running).toBe(true);
		expect(await ssh(probe('127.0.0.1:2018'))).toMatch(WEB);
		// Bound to loopback, the browser cannot open it.
		await expect(page.getByTestId('v2raya-local')).toBeVisible();
		await expect(page.getByTestId('v2raya-webui-link')).toHaveCount(0);

		// The running service follows an applied address.
		await address.fill('0.0.0.0:2019');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 30000 });
		await expect(page.getByTestId('v2raya-webui-link')).toHaveAttribute('href', /:2019\/$/);
		expect(await ssh(probe('192.168.1.1:2019'))).toMatch(WEB);

		// The log shows the newest lines.
		await page.getByRole('tab', { name: 'Log', exact: true }).click();
		await expect(page.getByTestId('v2raya-log-output')).toContainText(
			/v2rayA is listening at \S+:2019/,
			{ timeout: 15000 },
		);

		await page.getByTestId('v2raya-stop').click();
		await expect(page.getByTestId('v2raya-start')).toBeEnabled({ timeout: 15000 });
		const boot = page.getByTestId('v2raya-boot');
		if (wasEnabled === 'yes') {
			await page.getByTestId('v2raya-disable').click();
			await expect(boot).toContainText('Does not start at boot', { timeout: 15000 });
		} else {
			await page.getByTestId('v2raya-enable').click();
			await expect(boot).toContainText('Starts at boot', { timeout: 15000 });
		}
	} finally {
		await ssh(`
			/etc/init.d/v2raya stop >/dev/null 2>&1 || true
			/etc/init.d/v2raya ${wasEnabled === 'yes' ? 'enable' : 'disable'}
			cat <<'EOF_UCI' > /etc/config/v2raya
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'v2raya',
	route: 'services/v2raya',
	username: 'nuciv2rayaview',
	ready: 'v2raya-running',
	control: {
		object: 'nuci.v2raya',
		method: 'service',
		args: { action: 'start' },
	},
});
