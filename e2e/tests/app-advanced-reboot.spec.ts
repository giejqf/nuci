// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index.ts';
import type { Status } from '../../apps/nuci-app-advanced-reboot/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;

test('advanced-reboot: unsupported QEMU cannot select a bank; cancelling power-off sends no action', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	try {
		const st = await rpc.client.call<Status>('nuci.advanced-reboot', 'status');
		expect(st.board).toMatch(/qemu/);
		expect(st.supported).toBe(false);
		const error = await rpc.client
			.call('nuci.advanced-reboot', 'select', { bank: 2, expected: 1, confirm: true })
			.catch((e: unknown) => e);
		expect(isRpcError(error) && error.code === 8).toBe(true);
		await expect(
			rpc.client.call('nuci.advanced-reboot', 'poweroff', { confirm: false }),
		).rejects.toThrow();
		await expect(
			rpc.client.call('nuci.advanced-reboot', 'reboot', { confirm: false }),
		).rejects.toThrow();
		await expect(
			rpc.client.call('nuci.advanced-reboot', 'inspect', { bank: 2 }),
		).rejects.toThrow();
		let actions = 0;
		page.on('request', (request) => {
			if (request.url().endsWith('/ubus')) {
				const body: unknown = request.postDataJSON();
				const calls = Array.isArray(body) ? body : [body];
				for (const raw of calls) {
					const call = raw as { params?: unknown[] };
					if (call.params?.[1] === 'nuci.advanced-reboot' && call.params[2] !== 'status')
						actions++;
				}
			}
		});
		await login(page, 'system/advanced-reboot');
		await expect(page.getByTestId('ar-unsupported')).toBeVisible();
		await expect(page.getByTestId('ar-slots')).toHaveCount(0);
		await page.getByTestId('ar-poweroff').click();
		await expect(page.getByTestId('ar-confirm')).toBeVisible();
		await page.getByTestId('ar-cancel').click();
		await expect(page.getByTestId('ar-confirm')).not.toBeVisible();
		expect(actions).toBe(0);
	} finally {
		await rpc.session.logout();
	}
});

interface Request {
	id: number;
	jsonrpc: '2.0';
	method: string;
	params?: unknown[];
}
test('advanced-reboot: supported-bank UI requires the one-way acknowledgement and submits an explicit bank', async ({
	page,
}) => {
	const state: Status = {
		board: 'zyxel,wsm20',
		name: 'ZyXEL WSM20',
		supported: true,
		reason: null,
		active: 1,
		selected: 1,
		one_way: 2,
		poweroff: true,
		reboot: true,
		job: { name: 'advanced-reboot', running: false },
		inspection: { name: 'advanced-reboot-inspect', running: false },
		details: [],
		slots: [
			{
				id: 1,
				selected: true,
				active: true,
				kernel: 'mtd4',
				root: 'mtd5',
				label: 'OpenWrt test',
				firmware: 'OpenWrt test',
			},
			{
				id: 2,
				selected: false,
				active: false,
				kernel: 'mtd6',
				root: null,
				label: 'Vendor firmware',
				firmware: null,
			},
		],
	};
	const calls: Record<string, unknown>[] = [];
	await page.route('**/ubus', async (route) => {
		const body = route.request().postDataJSON() as Request | Request[];
		const requests = Array.isArray(body) ? body : [body];
		const mocked = requests.filter(
			(call) => call.method === 'call' && call.params?.[1] === 'nuci.advanced-reboot',
		);
		if (!mocked.length) return route.continue();
		const other = requests.filter((call) => !mocked.includes(call));
		const replies: Record<string, unknown>[] = [];
		if (other.length) {
			const response = await route.fetch({ postData: JSON.stringify(other) });
			const data: unknown = await response.json();
			replies.push(...((Array.isArray(data) ? data : [data]) as Record<string, unknown>[]));
		}
		for (const call of mocked) {
			if (call.params?.[2] === 'status')
				replies.push({ jsonrpc: '2.0', id: call.id, result: [0, state] });
			else {
				const args = call.params?.[3] as Record<string, unknown>;
				calls.push({ method: call.params?.[2], ...args });
				state.job.running = true;
				replies.push({ jsonrpc: '2.0', id: call.id, result: [0, state.job] });
			}
		}
		// No boot/power action from this test is ever forwarded to the real router.
		await route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify(Array.isArray(body) ? replies : replies[0]),
		});
	});
	await login(page, 'system/advanced-reboot');
	await expect(page.getByTestId('ar-slots')).toContainText('Vendor firmware');
	await page.getByTestId('ar-select-2').click();
	await expect(page.getByTestId('ar-confirm-action')).toBeDisabled();
	await page.getByTestId('ar-cancel').click();
	expect(calls).toEqual([]);
	await page.getByTestId('ar-select-2').click();
	await page.getByTestId('ar-acknowledge').check();
	await page.getByTestId('ar-confirm-action').click();
	await expect
		.poll(() => calls)
		.toEqual([{ method: 'select', bank: 2, expected: 1, confirm: true, acknowledge: true }]);
	await expect(page.getByRole('status').filter({ hasText: 'Reboot requested.' })).toBeVisible();
});

appChecks({
	id: 'advanced-reboot',
	route: 'system/advanced-reboot',
	username: 'e2earview',
	ready: 'ar-board',
	control: { object: 'nuci.advanced-reboot', method: 'poweroff', args: { confirm: false } },
});
