// SPDX-License-Identifier: Apache-2.0
import { expect } from '@playwright/test';
import type { createRpc } from '../../packages/rpc/src/index';
import { slow } from './timing';

interface ServiceStatus {
	running: boolean;
	job: { running: boolean };
}

/**
 * Stop an app's service. Installing a package starts its daemon, so a spec that
 * builds up its own state cannot expect a stopped one. Also when it does not
 * run: until it is stopped by hand, procd starts it once an apply enables it.
 */
export async function stopService(rpc: ReturnType<typeof createRpc>, object: string) {
	const status = () => rpc.client.call<ServiceStatus>(object, 'status');
	await rpc.client.call(object, 'service', { action: 'stop' });
	await expect
		.poll(
			async () => {
				const now = await status();
				return now.running || now.job.running;
			},
			{ timeout: slow(60_000) },
		)
		.toBe(false);
}
