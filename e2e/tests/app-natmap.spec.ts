// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-natmap/src/api';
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

/** Minimal RFC 5389 UDP STUN Binding responder for isolated target tests. */
async function startStunStub(
	port: number,
	mappedIp: [number, number, number, number],
	mappedPort: number,
): Promise<{ close(): Promise<void> }> {
	const sock = createSocket('udp4');
	sock.on('message', (msg, rinfo) => {
		// Binding Request: type 0x0001, magic cookie 0x2112A442 at offset 4.
		if (msg.length < 20) return;
		if (msg.readUInt16BE(0) !== 0x0001 || msg.readUInt32BE(4) !== 0x2112a442) return;
		const res = Buffer.alloc(32);
		res.writeUInt16BE(0x0101, 0); // Binding Success Response
		res.writeUInt16BE(12, 2); // Attribute length
		res.writeUInt32BE(0x2112a442, 4); // Magic cookie
		msg.copy(res, 8, 8, 20); // Transaction ID
		res.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
		res.writeUInt16BE(8, 22);
		res.writeUInt8(0, 24);
		res.writeUInt8(0x01, 25); // IPv4
		res.writeUInt16BE(mappedPort ^ 0x2112, 26);
		const ipInt =
			((mappedIp[0] << 24) | (mappedIp[1] << 16) | (mappedIp[2] << 8) | mappedIp[3]) >>> 0;
		res.writeUInt32BE((ipInt ^ 0x2112a442) >>> 0, 28);
		sock.send(res, rinfo.port, rinfo.address);
	});
	await new Promise<void>((resolve, reject) => {
		sock.once('error', reject);
		sock.bind(port, '0.0.0.0', resolve);
	});
	return { close: () => new Promise((resolve) => sock.close(resolve)) };
}

test('NATMap: staged rule creation, validation, live STUN mapping, notify script and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.natmap', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-natmap-' + Date.now();
	const stunPort = 13478;
	const stun = await startStunStub(stunPort, [203, 0, 113, 42], 45678);

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('natmap-ready')).toBeVisible();
	}

	try {
		ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/natmap '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
cat > '${home}/notify.sh' <<'SCRIPT'
#!/bin/sh
printf '%s %s %s %s\n' "$1" "$2" "$4" "$5" > '${home}/notified'
SCRIPT
chmod 755 '${home}/notify.sh'
/etc/init.d/natmap stop >/dev/null 2>&1 || true
`);

		await login(page, 'services/natmap');
		await expect(page.getByTestId('natmap-ready')).toBeVisible();
		const initialRows = await page.locator('[data-testid^="natmap-row-"]').count();

		// Cancel stages nothing.
		await page.getByTestId('natmap-add').click();
		await page.getByTestId('natmap-field-port').fill('19999');
		await page.getByTestId('natmap-cancel').click();
		expect(await page.locator('[data-testid^="natmap-row-"]').count()).toBe(initialRows);

		// Invalid bind port is rejected before staging.
		await page.getByTestId('natmap-add').click();
		await page.getByTestId('natmap-field-stun').fill(`10.0.2.2:${stunPort}`);
		await page.getByTestId('natmap-field-port').fill('70000');
		await page.getByTestId('natmap-done').click();
		await expect(page.getByRole('alert')).toBeVisible();

		// Valid UDP rule with local STUN stub, forward target and notify script.
		await page.getByTestId('natmap-field-family').selectOption('ipv4');
		await page.getByTestId('natmap-field-port').fill('18088');
		await page.getByTestId('natmap-field-interval').fill('10');
		await page.getByTestId('natmap-field-stun-cycle').fill('1');
		await page.getByTestId('natmap-field-forward-mode').check();
		await page.getByTestId('natmap-field-forward-target').fill('127.0.0.1');
		await page.getByTestId('natmap-field-forward-port').fill('18089');
		await page.getByTestId('natmap-field-forward-timeout').fill('30');
		await page.getByTestId('natmap-field-notify').fill(`${home}/notify.sh`);
		await page.getByTestId('natmap-done').click();
		expect(await page.locator('[data-testid^="natmap-row-"]').count()).toBe(initialRows + 1);

		await apply();
		await page.getByTestId('natmap-start').click();
		await waitJob();

		await expect
			.poll(
				async () =>
					Object.values((await status()).instances).some(
						(i) => i.running && i.ip === '203.0.113.42' && i.port === 45678,
					),
				{ timeout: slow(30000) },
			)
			.toBe(true);

		await expect(page.getByTestId('natmap-table')).toContainText('203.0.113.42');
		await expect(page.getByTestId('natmap-table')).toContainText('45678');

		const notified = ssh(`cat '${home}/notified'`);
		expect(notified.trim()).toBe('203.0.113.42 45678 18088 udp');

		// Exercise boot and stop controls.
		await page.getByTestId('natmap-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('natmap-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('natmap-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await stun.close();
		ssh(`set -eu
/etc/init.d/natmap stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/natmap; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/natmap ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/natmap start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'natmap',
	route: 'services/natmap',
	username: 'nucinatmapview',
	ready: 'natmap-ready',
	control: { object: 'nuci.natmap', method: 'service', args: { action: 'restart' } },
	config: { name: 'natmap', section: '@natmap[0]', option: 'enable', value: '1' },
});
