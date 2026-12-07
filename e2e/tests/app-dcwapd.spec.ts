// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-dcwapd/src/api';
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
test('dcwapd: staged bridge, native kernel filters and real UDP MAC remapping', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.dcwapd', 'status'),
		initial = await status(),
		before = await rpc.uci.getAll('dcwapd'),
		networkBefore = await rpc.uci.getAll('network');
	const suffix = Date.now().toString(36).slice(-4),
		primary = `br-dp${suffix}`,
		data = `br-dd${suffix}`,
		original = `dp${suffix}`,
		alternate = `dd${suffix}`,
		originalPeer = `op${suffix}`,
		alternatePeer = `od${suffix}`,
		nsOriginal = `nuci-dcw-o-${suffix}`,
		nsAlternate = `nuci-dcw-a-${suffix}`,
		home = `/tmp/nuci-e2e-dcw-${Date.now()}`;
	const originalMac = '02:cc:00:00:00:02',
		alternateMac = '02:cc:00:00:00:03';
	async function action(action: string) {
		await rpc.client.call('nuci.dcwapd', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function mrm() {
		const r = await rpc.file.exec('/bin/mrmctl', [
			'remap',
			'TFP_Default',
			originalMac,
			alternateMac,
			alternate,
		]);
		expect(r.code, r.stderr).toBe(0);
	}
	async function output(which: string) {
		try {
			return await rpc.file.read(`${home}/${which}.log`);
		} catch {
			return '';
		}
	}
	function send(payload: string) {
		ssh(
			`set -e\nprintf '%s\\n' '${payload}' | /usr/bin/ncat -u --send-only -w 1 198.18.225.2 43222\n`,
		);
	}
	try {
		await action('stop');
		ssh(`set -e
umask 077
mkdir -m 700 '${home}'
ip netns add '${nsOriginal}'
ip netns add '${nsAlternate}'
ip link add '${primary}' type bridge
ip addr add 198.18.225.1/24 dev '${primary}'
ip link set '${primary}' up
ip link add '${original}' type veth peer name '${originalPeer}'
ip link add '${alternate}' type veth peer name '${alternatePeer}'
ip link set '${original}' master '${primary}'
ip link set '${original}' up
ip link set '${alternate}' up
ip link set '${originalPeer}' netns '${nsOriginal}'
ip link set '${alternatePeer}' netns '${nsAlternate}'
ip -n '${nsOriginal}' link set lo up
ip -n '${nsAlternate}' link set lo up
ip -n '${nsOriginal}' link set '${originalPeer}' address '${originalMac}' up
ip -n '${nsAlternate}' link set '${alternatePeer}' address '${alternateMac}' up
ip -n '${nsOriginal}' addr add 198.18.225.2/24 dev '${originalPeer}'
ip -n '${nsAlternate}' addr add 198.18.225.2/24 dev '${alternatePeer}'
ip netns exec '${nsOriginal}' /usr/bin/ncat -u -l -k 43222 >'${home}/original.log' 2>&1 </dev/null &
ip netns exec '${nsAlternate}' /usr/bin/ncat -u -l -k 43222 >'${home}/alternate.log' 2>&1 </dev/null &
`);
		await login(page, 'network/dcwapd');
		await page.locator('[data-uci="dcwapd.general.enabled"]').check();
		await page.getByTestId('dcw-general-tmpdir').fill(home);
		await page.locator('[data-uci="dcwapd.channelset0.enabled"]').check();
		await page.getByTestId('dcw-channelset0-ssid').fill('NuCI Primary');
		await page.getByTestId('dcw-channelset0-bridge').fill(primary);
		await page.getByTestId('dcw-datachannel0-ssid').fill('NuCI Data');
		await page.getByTestId('dcw-datachannel0-bridge').fill(data);
		await page.getByTestId('dcw-datachannel0-interfaces').fill(alternate);
		await page.getByTestId('dcw-filter0-source_port').fill('*');
		await page.getByTestId('dcw-filter0-dest_port').fill('43222');
		await page.getByLabel('Protocol', { exact: true }).first().selectOption('udp');
		await page.getByTestId('dcw-TFP_Default-filters').fill('filter0');
		await page.getByTestId('dcw-datachannel0-prepare').click();
		expect(Object.values(await rpc.uci.getAll('network')).some((s) => s.name === data)).toBe(
			false,
		);
		expect(await rpc.uci.get('dcwapd', 'general', 'tmpdir')).toBe(before.general!.tmpdir);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect.poll(async () => (await status()).missing_bridges).toEqual([]);
		expect(
			Object.values(await rpc.uci.getAll('network')).some(
				(s) => s.name === data && s.type === 'bridge',
			),
		).toBe(true);
		await page.getByTestId('dcw-start').click();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect.poll(async () => (await status()).kernel.filters).toBe(1);
		expect((await status()).kernel.output).toContain('proto=udp');
		expect((await rpc.file.stat(`${home}/TFP_Default.tfp`)).mode & 0o777).toBe(0o600);
		send('dcw-baseline-original');
		await expect.poll(() => output('original')).toContain('dcw-baseline-original');
		await mrm();
		await expect.poll(async () => (await status()).kernel.remaps).toBe(1);
		send('dcw-remapped-alternate');
		await expect.poll(() => output('alternate')).toContain('dcw-remapped-alternate');
		expect(await output('original')).not.toContain('dcw-remapped-alternate');
		writeFileSync(
			'/tmp/nuci-dcwapd-target-status.json',
			JSON.stringify(await status(), null, 2),
		);
		await page.getByLabel('Protocol', { exact: true }).first().selectOption('tcp');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect.poll(async () => (await status()).kernel.remaps).toBe(0);
		await mrm();
		send('dcw-filter-mismatch-original');
		await expect.poll(() => output('original')).toContain('dcw-filter-mismatch-original');
		expect(await output('alternate')).not.toContain('dcw-filter-mismatch-original');
		await action(initial.boot ? 'disable' : 'enable');
		expect((await status()).boot).toBe(!initial.boot);
		const applied = await rpc.uci.getAll('network');
		await page.getByTestId('dcw-stop').click();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(false);
		await expect.poll(async () => (await status()).kernel.filters).toBe(0);
		expect(await rpc.uci.getAll('network')).toEqual(applied);
		expect((await status()).interfaces).toContain(data);
		await expect(
			rpc.client.call('nuci.dcwapd', 'service', { action: 'restart;reboot' }),
		).rejects.toThrow();
	} finally {
		await action('stop');
		await restoreConfig(rpc, 'dcwapd', before);
		await restoreConfig(rpc, 'network', networkBefore);
		await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		ssh(`
for ns in '${nsOriginal}' '${nsAlternate}'; do
 for pid in $(ip netns pids "$ns" 2>/dev/null); do kill "$pid" 2>/dev/null || true; done
 ip netns del "$ns" 2>/dev/null || true
done
ip link del '${original}' 2>/dev/null || true
ip link del '${alternate}' 2>/dev/null || true
ip link del '${primary}' 2>/dev/null || true
ip link del '${data}' 2>/dev/null || true
rm -rf '${home}'
ucode -e 'import {readfile,unlink} from "fs";let raw=readfile("/tmp/nuci-dcwapd-generated.json");if(raw&&json(raw).dir==ARGV[0])unlink("/tmp/nuci-dcwapd-generated.json");' '${home}'
`);
		if (initial.running) await action('start');
		await rpc.session.logout();
	}
});
appChecks({
	id: 'dcwapd',
	route: 'network/dcwapd',
	username: 'e2edcwview',
	ready: 'dcw-general-tmpdir',
	control: { object: 'nuci.dcwapd', method: 'service', args: { action: 'stop' } },
	extraDenied: [
		{ object: 'uci', method: 'get', args: { config: 'network' } },
		{ object: 'uci', method: 'get', args: { config: 'wireless' } },
	],
	config: { name: 'dcwapd', section: 'general', option: 'enabled', value: '1' },
});
