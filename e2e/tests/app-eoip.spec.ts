// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-eoip/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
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
test('eoip: staged tunnels forward real Ethernet frames, create VLANs and recover their owned daemon', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.eoip', 'status'),
		before = await rpc.uci.getAll('eoip'),
		initial = await status(),
		home = '/tmp/nuci-e2e-eoip-' + Date.now();
	const identity = () => ssh('/usr/libexec/nuci/eoip-controller identity || true\n').trim();
	async function action(action: string) {
		await rpc.client.call('nuci.eoip', 'service', { action });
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
		await action('stop');
		for (const [name, s] of Object.entries(before))
			if (s['.type'] === 'eoip') await rpc.uci.set('eoip', name, { enabled: '0' });
		await rpc.uci.add(
			'eoip',
			'eoip',
			{ enabled: '0', name: '991', idtun: '2301', dst: '192.0.2.1', dynamic: '0' },
			'probe',
		);
		await rpc.uci.apply(false);
		ssh(`set -e\numask 077\nmkdir -m 700 '${home}'\n`);
		await login(page, 'network/eoip');
		await expect(page.getByTestId('eoip-running')).toContainText('Stopped');
		await page.locator('[data-uci="eoip.probe.enabled"]').check();
		await page.getByTestId('eoip-probe-dst').fill('127.0.0.1');
		await page.getByTestId('eoip-probe-vlan').fill('100\n200');
		expect(await rpc.uci.get('eoip', 'probe', 'enabled')).toBe('0');
		expect(await rpc.uci.get('eoip', 'probe', 'dst')).toBe('192.0.2.1');
		const guardedApply = Date.now();
		await apply();
		expect(Date.now() - guardedApply).toBeGreaterThanOrEqual(10000);
		expect((await status()).running).toBe(false);
		await page.getByTestId('eoip-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect
			.poll(async () =>
				(await status()).tunnels
					.find((t) => t.name === 'probe')
					?.vlans.every((v) => v.present),
			)
			.toBe(true);
		const first = identity();
		expect(first).toMatch(/^\d+ \d+$/);
		const count = (await status()).tunnels.find((t) => t.name === 'probe')?.device?.rx ?? 0;
		ssh(
			`set -e\n/usr/libexec/nuci/run-job eoip-capture /usr/bin/timeout 15 /usr/bin/tcpdump -U -i lo -c 1 -w '${home}/gre.pcap' ip proto 47\nsleep 1\nip address add 198.18.1.1/30 dev zeoip991.100\nping -c 1 -W 1 198.18.1.2 >/dev/null 2>&1 || true\n`,
		);
		await expect
			.poll(
				async () =>
					(await status()).tunnels.find((t) => t.name === 'probe')?.device?.rx ?? 0,
			)
			.toBeGreaterThan(count);
		await expect
			.poll(
				() =>
					ssh(
						`test -s /tmp/nuci-jobs/eoip-capture/rc && cat /tmp/nuci-jobs/eoip-capture/rc || true\n`,
					).trim(),
				{ timeout: slow(20000) },
			)
			.toBe('0');
		const capture = Buffer.from(
				ssh(
					`/usr/bin/ucode -e 'import {readfile} from "fs";print(b64enc(readfile(ARGV[0])));' '${home}/gre.pcap'\n`,
				).replace(/\s/g, ''),
				'base64',
			),
			offset = capture.indexOf(Buffer.from([0x20, 0x01, 0x64, 0x00]));
		expect(offset).toBeGreaterThan(24);
		expect(capture.readUInt16LE(offset + 6)).toBe(2301);
		expect(capture.readUInt16BE(offset + 4)).toBeGreaterThanOrEqual(14);
		await expect(page.getByTestId('eoip-probe-state')).toContainText('Device present');
		// A second native process is outside the app's ownership and must survive reload/stop.
		ssh(
			`set -e\ncat > '${home}/nuci-eoip-e2e-peer.cfg' <<'PEER'\n[zeoip994]\nid=2320\ndst=127.0.0.1\ndynamic=0\nPEER\n/usr/bin/eoip '${home}/nuci-eoip-e2e-peer.cfg' >'${home}/peer.log' 2>&1 </dev/null\nsleep 1\n`,
		);
		await page.getByTestId('eoip-probe-idtun').fill('2302');
		await page.getByTestId('eoip-probe-vlan').fill('100\n300');
		await page.locator('[data-uci="eoip.probe.dynamic"]').check();
		await apply();
		await expect.poll(identity).not.toBe(first);
		await expect
			.poll(async () =>
				(await status()).tunnels
					.find((t) => t.name === 'probe')
					?.vlans.every((v) => v.present),
			)
			.toBe(true);
		expect(
			ssh(
				'if test -d /sys/class/net/zeoip991.200; then echo present; else echo absent; fi\n',
			).trim(),
		).toBe('absent');
		expect((await status()).tunnels.find((t) => t.name === 'probe')?.dynamic).toBe(true);
		const former = identity();
		ssh(
			'set -e\np="$(ubus call service list \'{"name":"nuci-eoip"}\' | jsonfilter -e \'@["nuci-eoip"].instances.instance1.pid\')"\ncase "$p" in \'\'|*[!0-9]*)exit 1;;esac\nkill -KILL "$p"\n',
		);
		await expect.poll(identity, { timeout: slow(25000) }).not.toBe(former);
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect
			.poll(async () =>
				(await status()).tunnels
					.find((t) => t.name === 'probe')
					?.vlans.every((v) => v.present),
			)
			.toBe(true);
		await page.getByRole('button', { name: 'Add disabled tunnel', exact: true }).click();
		await page.getByTestId('eoip-tunnel1-name').fill('992');
		await page.getByTestId('eoip-tunnel1-idtun').fill('2303');
		await page.getByTestId('eoip-tunnel1-dst').fill('127.0.0.1');
		await page.locator('[data-uci="eoip.tunnel1.enabled"]').check();
		await apply();
		await expect
			.poll(
				async () =>
					(await status()).tunnels.filter((t) => t.enabled && t.device?.present).length,
			)
			.toBe(2);
		await page
			.getByRole('group', { name: 'tunnel1', exact: true })
			.getByRole('button', { name: 'Remove tunnel', exact: true })
			.click();
		await apply();
		await expect
			.poll(
				async () =>
					(await status()).tunnels.filter((t) => t.enabled && t.device?.present).length,
			)
			.toBe(1);
		await page.getByTestId('eoip-enable').click();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('eoip-disable').click();
		await expect.poll(async () => (await status()).boot).toBe(false);
		await page.getByRole('button', { name: 'Service log', exact: true }).click();
		await expect(page.getByTestId('eoip-log')).toBeVisible();
		await page
			.getByRole('group', { name: 'probe', exact: true })
			.getByRole('button', { name: 'Remove tunnel', exact: true })
			.click();
		await apply();
		await expect.poll(async () => (await status()).running).toBe(false);
		expect(
			ssh(
				'if test -d /sys/class/net/zeoip991; then echo present; else echo absent; fi\n',
			).trim(),
		).toBe('absent');
		expect(ssh('test -d /sys/class/net/zeoip994 && echo present\n').trim()).toBe('present');
	} finally {
		ssh(
			`p="$(cat /var/run/eoip-nuci-eoip-e2e-peer.cfg 2>/dev/null || true)"\ncase "$p" in ''|*[!0-9]*) ;; *) if test "$(readlink "/proc/$p/exe")" = /usr/bin/eoip && tr '\\000' '\\n' <"/proc/$p/cmdline" | grep -Fx '${home}/nuci-eoip-e2e-peer.cfg' >/dev/null; then kill -TERM "$p"; fi;; esac\n`,
		);
		await action('stop').catch(() => {});
		await restoreConfig(rpc, 'eoip', before);
		if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		if (initial.running) await action('start');
		ssh(`rm -rf '${home}'\n`);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'eoip',
	route: 'network/eoip',
	username: 'nuciveoip',
	ready: 'eoip-running',
	control: { object: 'nuci.eoip', method: 'service', args: { action: 'restart' } },
	config: { name: 'eoip', section: 'main', option: 'enabled', value: '1' },
});
