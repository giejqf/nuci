// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TravelmateStatus } from '../../apps/nuci-app-travelmate/src/api';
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

test('Travelmate: staged global + uplink UCI, live trm_runtime.json rendering and service controls', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/travelmate');
	try {
		await ssh(`
			/etc/init.d/travelmate stop >/dev/null 2>&1 || true
			printf '{"data":{"travelmate_status":"running (not connected)","travelmate_version":"2.4.9","station_id":"radio0/LabWiFi/-","station_interface":"trm_wwan"}}\n' > /tmp/trm_runtime.json
		`);

		await login(page, 'services/travelmate');
		await expect(page.getByTestId('travelmate-runtime')).toContainText('2.4.9');
		await expect(page.getByTestId('travelmate-runtime')).toContainText('LabWiFi');

		// Stage uplink interface name and add a saved uplink profile via host UCI apply bar.
		await page.getByTestId('travelmate-iface').fill('trm_wwan');
		await page.getByRole('tab', { name: 'Saved Uplinks' }).click();
		await page.getByTestId('travelmate-add-uplink').click();
		await page.getByTestId('travelmate-uplink-ssid').fill('CoffeeShop');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		const saved = await ssh('uci show travelmate');
		expect(saved).toContain("travelmate.global.trm_iface='trm_wwan'");
		expect(saved).toContain("ssid='CoffeeShop'");

		const st = await rpc.client.call<TravelmateStatus>('nuci.travelmate', 'status');
		expect(st.installed).toBe(true);
		expect(st.runtime?.travelmate_version).toBe('2.4.9');
	} finally {
		await ssh(`
			/etc/init.d/travelmate stop >/dev/null 2>&1 || true
			rm -f /tmp/trm_runtime.json
			cat <<'EOF_UCI' > /etc/config/travelmate
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'travelmate',
	route: 'services/travelmate',
	username: 'nucitrmview',
	ready: 'travelmate-refresh',
	control: {
		object: 'nuci.travelmate',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{
			object: 'nuci.travelmate',
			method: 'setup',
			args: { iface: 'trm_wwan', zone: 'wan', metric: '100' },
		},
	],
});
