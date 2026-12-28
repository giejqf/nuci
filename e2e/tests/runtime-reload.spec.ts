// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
const root = fileURLToPath(new URL('../../', import.meta.url));
function lab(command: string): string {
	return execFileSync('bash', ['-c', `. tools/qemu/common.sh\nlab_ssh '${command}'`], {
		cwd: root,
		encoding: 'utf8',
	});
}
const descriptorCount = () => Number(lab('ls /proc/$(pidof rpcd)/fd | wc -l').trim());
test('rpcd reloads keep source descriptors bounded and preserve the session and saved UCI delta', async () => {
	// Twelve restarts, each with every plugin: up to 30 s apiece on a slow CI runner.
	test.setTimeout(slow(240000));
	const rpc = createRpc({
		endpoint: `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`,
		storage: null,
	});
	await rpc.session.login('root', rootPassword());
	const sid = rpc.client.sid,
		before = descriptorCount(),
		option = `e2e_runtime_reload_${Date.now()}`;
	try {
		await rpc.uci.set('nuci', 'main', { [option]: 'retained' });
		for (let n = 0; n < 12; n++) {
			// Exercise native HUP and the package hook's synchronized wrapper.
			lab(n % 2 ? '/usr/libexec/nuci/reload' : '/etc/init.d/rpcd reload');
			await expect
				.poll(
					async () => {
						try {
							await rpc.client.call('nuci.apps', 'list');
							return true;
						} catch {
							return false;
						}
					},
					{ timeout: slow(15000) },
				)
				.toBe(true);
			expect(rpc.client.sid === sid).toBe(true);
			expect(await rpc.uci.get('nuci', 'main', option)).toBe('retained');
		}
		// Exercise VM garbage collection while borrowed source handles remain pinned.
		for (let n = 0; n < 500; n++) await rpc.client.call('nuci.apps', 'list');
		expect(descriptorCount()).toBeLessThanOrEqual(before + 8);
		expect(rpc.client.sid === sid).toBe(true);
		expect(await rpc.uci.get('nuci', 'main', option)).toBe('retained');
	} finally {
		await rpc.uci.revert('nuci');
		await rpc.session.logout();
	}
});
