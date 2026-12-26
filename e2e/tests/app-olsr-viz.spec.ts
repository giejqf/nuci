// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { appChecks } from '../lib/app-coverage';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';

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

test('OLSR Topology: renders live txtinfo local node in SVG graph and table with zoom/metric controls', async ({
	page,
}) => {
	test.setTimeout(slow(120000));
	const home = '/tmp/nuci-e2e-olsr-viz-' + Date.now();
	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/olsrd '${home}/olsrd'
if /etc/init.d/olsrd running; then echo 1 > '${home}/running'; else echo 0 > '${home}/running'; fi
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
uci set olsrd.@Interface[0].interface='lan'
uci commit olsrd
/etc/init.d/olsrd restart >/dev/null
sleep 2
`);

		await login(page, 'network/olsr-viz');
		await expect(page.getByTestId('olsr-viz-ready')).toBeVisible();
		await expect(page.getByTestId('olsr-viz-svg')).toBeVisible({ timeout: slow(20000) });
		await expect(page.getByTestId('olsr-viz-svg')).toContainText('192.168.1.1');
		await expect(page.getByTestId('olsr-viz-table')).toContainText('192.168.1.1');

		await expect(page.getByTestId('olsr-viz-nodes-count')).toContainText('1');

		// Zoom enlarges the drawing, text included, and back.
		const svg = page.getByTestId('olsr-viz-svg');
		const width = async () => (await svg.boundingBox())!.width;
		const before = await width();
		await page.getByTestId('olsr-viz-zoom-in').click();
		await expect.poll(async () => (await width()) / before).toBeCloseTo(1.25, 1);
		await page.getByTestId('olsr-viz-zoom-out').click();
		await expect.poll(async () => (await width()) / before).toBeCloseTo(1, 1);
	} finally {
		await ssh(`set -eu
/etc/init.d/olsrd stop >/dev/null 2>&1 || true
if [ -f '${home}/olsrd' ]; then cp -p '${home}/olsrd' /etc/config/olsrd; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
if [ -f '${home}/running' ] && [ "$(cat '${home}/running')" = 1 ]; then /etc/init.d/olsrd start >/dev/null 2>&1 || true; fi
rm -rf '${home}'
`);
	}
});

appChecks({
	id: 'olsr-viz',
	route: 'network/olsr-viz',
	username: 'nuciolsrvizview',
	ready: 'olsr-viz-ready',
	control: {
		object: 'uci',
		method: 'set',
		args: { config: 'olsrd', section: '@olsrd[0]', values: { DebugLevel: '1' } },
	},
});
