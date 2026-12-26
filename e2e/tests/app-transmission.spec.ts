// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TransmissionStatus } from '../../apps/nuci-app-transmission/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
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

/** The status line of the RPC endpoint on this port, from the router itself. */
const probeRpc = (port: number) =>
	ssh(`
		for i in $(seq 20); do
			answer="$(printf 'GET /transmission/rpc HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n' | nc 127.0.0.1 ${port} 2>/dev/null)"
			case "$answer" in *X-Transmission-Session-Id*) echo TRANSMISSION_RPC_OK; exit 0 ;; esac
			sleep 1
		done
		exit 1
	`);

test('Transmission: staged settings, live RPC endpoint, restart after an apply', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<TransmissionStatus>('nuci.transmission', 'status');
	const origUci = await ssh('cat /etc/config/transmission');
	const port = page.getByTestId('transmission-rpc_port');
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(60000) });
	}
	try {
		await ssh(`
			/etc/init.d/transmission stop >/dev/null 2>&1 || true
			uci set transmission.@transmission[0].enabled=0
			uci commit transmission
		`);

		await login(page, 'services/transmission');
		// The stock init script starts nothing while the setting is off.
		await expect(page.getByTestId('transmission-off')).toBeVisible();
		await expect(page.getByTestId('transmission-start')).toBeDisabled();
		await page.getByTestId('transmission-enabled').check();

		await page.getByRole('tab', { name: 'Web interface' }).click();
		await port.fill('99999');
		await expect(page.getByText('Enter a port between 1 and 65535.')).toBeVisible();
		await port.fill('9092');
		// A quote would break the generated settings.json.
		await page.getByTestId('transmission-rpc_username').fill('a"b');
		await expect(page.getByText('Quotation marks, backslashes')).toBeVisible();
		await page.getByTestId('transmission-rpc_username').fill('');
		await apply();

		await page.getByTestId('transmission-start').click();
		await expect(page.getByTestId('transmission-running')).toHaveText('Running', {
			timeout: slow(20000),
		});
		const st = await status();
		expect(st.running).toBe(true);
		expect(st.rpc_port).toBe(9092);
		expect(st.restart_needed).toBe(false);
		expect(await probeRpc(9092)).toContain('TRANSMISSION_RPC_OK');
		await expect(page.getByTestId('transmission-open')).toHaveAttribute(
			'href',
			'http://127.0.0.1:9092',
		);

		// Applying does not reach the running daemon: the page says so until a restart.
		await port.fill('9093');
		await apply();
		await expect(page.getByTestId('transmission-restart-needed')).toBeVisible();
		await page.getByTestId('transmission-restart').click();
		await expect(page.getByTestId('transmission-restart-needed')).toHaveCount(0, {
			timeout: slow(30000),
		});
		expect(await probeRpc(9093)).toContain('TRANSMISSION_RPC_OK');

		await page.getByTestId('transmission-stop').click();
		await expect(page.getByTestId('transmission-running')).toHaveText('Stopped', {
			timeout: slow(20000),
		});
	} finally {
		await ssh(`
			/etc/init.d/transmission stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/transmission
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'transmission',
	route: 'services/transmission',
	username: 'nucitrview',
	ready: 'transmission-enabled',
	control: {
		object: 'nuci.transmission',
		method: 'service',
		args: { action: 'start' },
	},
	config: {
		name: 'transmission',
		section: '@transmission[0]',
		option: 'rpc_port',
		value: '9099',
	},
});
