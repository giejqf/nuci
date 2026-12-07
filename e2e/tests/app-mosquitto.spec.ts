// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-mosquitto/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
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
			timeout: 45000,
		},
	);
}

test('Mosquitto: staged UCI generation, private permissions, real pub/sub on primary and extra listeners, bridges and controls', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.mosquitto', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-mosquitto-' + Date.now();
	const persistDir = '/tmp/nuci-mosq-persist-' + Date.now() + '/';

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('mosquitto-ready')).toBeVisible();
	}

	try {
		ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/mosquitto '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
uci set mosquitto.owrt.use_uci='0'
uci set mosquitto.mosquitto.nuci_unknown='preserved'
uci commit mosquitto
/etc/init.d/nuci-mosquitto stop >/dev/null 2>&1 || true
`);

		await login(page, 'services/mosquitto');
		await expect(page.getByTestId('mosquitto-ready')).toBeVisible();
		await expect(page.getByTestId('mosquitto-stock-notice')).toBeVisible();

		// Enable UCI generation and configure general settings.
		await page.getByTestId('mosquitto-use-uci').check();
		await page.getByTestId('mosquitto-log-syslog').check();
		await page.getByTestId('mosquitto-no-remote').selectOption('1');
		await page.getByTestId('mosquitto-allow-anon').selectOption('1');
		await page.getByTestId('mosquitto-sys-interval').fill('10');

		// Configure persistence.
		await page.getByRole('tab', { name: 'Persistence', exact: true }).click();
		await page.getByTestId('mosquitto-persistence').check();
		await page.getByTestId('mosquitto-client-expiration').fill('6h');
		await page.getByTestId('mosquitto-persist-file').fill('mosquitto.db');
		await page.getByTestId('mosquitto-persist-location').fill(persistDir);

		// Listeners: cancel stages nothing, invalid port rejected, valid listener added.
		await page.getByRole('tab', { name: 'Listeners', exact: true }).click();
		await page.getByTestId('mosquitto-add-listener').click();
		await page.getByTestId('mosquitto-listener-port').fill('1899');
		await page.getByTestId('mosquitto-listener-cancel').click();
		await expect(page.getByTestId('mosquitto-listeners-table')).toHaveCount(0);

		await page.getByTestId('mosquitto-add-listener').click();
		await page.getByTestId('mosquitto-listener-port').fill('70000');
		await page.getByTestId('mosquitto-listener-done').click();
		await expect(page.getByRole('alert')).toBeVisible();

		await page.getByTestId('mosquitto-listener-bind').fill('127.0.0.1');
		await page.getByTestId('mosquitto-listener-port').fill('1885');
		await page.getByTestId('mosquitto-listener-protocol').selectOption('mqtt');
		await page.getByTestId('mosquitto-listener-done').click();
		await expect(page.getByTestId('mosquitto-listeners-table')).toContainText('1885');

		// Bridges: missing topic rejected, valid bridge added without leaking secrets to DOM.
		await page.getByRole('tab', { name: 'Bridges', exact: true }).click();
		await page.getByTestId('mosquitto-add-bridge').click();
		await page.getByTestId('mosquitto-bridge-connection').fill('edge1');
		await page.getByTestId('mosquitto-bridge-address').fill('127.0.0.1:1886');
		await page.getByTestId('mosquitto-bridge-done').click();
		await expect(page.getByRole('alert')).toBeVisible();

		await page.getByTestId('mosquitto-bridge-topics').fill('sensors/# out 1');
		await page.getByTestId('mosquitto-bridge-password').fill('nuci-secret-pass-99');
		await page.getByTestId('mosquitto-bridge-identity').fill('edge-psk-id');
		await page.getByTestId('mosquitto-bridge-psk').fill('0123456789abcdef');
		await page.getByTestId('mosquitto-bridge-done').click();
		await expect(page.getByTestId('mosquitto-bridges-table')).toContainText('edge1');
		await expect(page.getByTestId('mosquitto-bridges-table')).toContainText('PSK');
		await expect(page.locator('body')).not.toContainText('nuci-secret-pass-99');
		await expect(page.locator('body')).not.toContainText('0123456789abcdef');

		// Apply staged changes and start broker.
		await apply();
		await page.getByTestId('mosquitto-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('mosquitto-running')).toContainText('Running');

		const live = await status();
		expect(live.config_mode).toBe('uci');
		expect(live.config_file).toBe('/tmp/mosquitto.generated.conf');
		expect(JSON.stringify(live)).not.toContain('nuci-secret-pass-99');
		expect(JSON.stringify(live)).not.toContain('0123456789abcdef');

		// Verify private permissions, unknown option preservation and real pub/sub on 1883 and 1885.
		const targetOut = ssh(`set -eu
ucode -e 'import { lstat } from "fs"; for (let p in ["/etc/config/mosquitto", "/tmp/mosquitto.generated.conf"]) { let s = lstat(p); if (!s || (s.mode & 511) != 384) exit(1); }'
[ "$(uci get mosquitto.mosquitto.nuci_unknown)" = "preserved" ]
[ -d '${persistDir}' ]
for port in 1883 1885; do
	mosquitto_sub -h 127.0.0.1 -p "$port" -t "nuci/e2e/$port" -C 1 -W 8 > '${home}/sub.'"$port" &
	spid=$!
	sleep 1
	mosquitto_pub -h 127.0.0.1 -p "$port" -t "nuci/e2e/$port" -m "ok-$port"
	wait "$spid"
	[ "$(cat '${home}/sub.'"$port")" = "ok-$port" ]
done
echo PUBSUB_OK
`);
		expect(targetOut).toContain('PUBSUB_OK');

		// Exercise boot toggle and stop.
		await page.getByTestId('mosquitto-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).boot).toBe(false);
		await page.getByTestId('mosquitto-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('mosquitto-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		ssh(`set -eu
/etc/init.d/nuci-mosquitto stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/mosquitto; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/nuci-mosquitto ${initial.boot ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/nuci-mosquitto start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}' '${persistDir}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'mosquitto',
	route: 'services/mosquitto',
	username: 'nucimosqview',
	ready: 'mosquitto-ready',
	control: { object: 'nuci.mosquitto', method: 'service', args: { action: 'restart' } },
	config: { name: 'mosquitto', section: 'owrt', option: 'use_uci', value: '1' },
});
