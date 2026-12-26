// SPDX-License-Identifier: Apache-2.0
// The router serves NuCI, /ubus answers, / redirects (D16).

import { expect, test } from '@playwright/test';
import { openwrtVersion } from '../lib/firmware';
import { NULL_SID, rootPassword, ubus } from '../lib/router';
import { slow } from '../lib/timing';
import { TRANSPORT } from '../lib/transport';

test('/nuci/ serves the SPA with the login form', async ({ page }) => {
	await page.goto('/nuci/');
	await expect(page).toHaveTitle('NuCI');
	await expect(page.getByTestId('login-form')).toBeVisible();
	// system.board via the null session (unauthenticated ACL)
	await expect(page.getByTestId('login-model')).toContainText('OpenWrt 25.12');
});

test('/ redirects to /nuci/ when LuCI is absent', async ({ page }) => {
	await page.goto('/');
	await expect(page).toHaveURL(/\/nuci\/$/);
});

test('/ubus answers system.board for the null session', async ({ request }) => {
	const reply = await ubus<{ release: { distribution: string; version: string } }>(
		request,
		NULL_SID,
		'system',
		'board',
	);
	expect(reply.result?.[0]).toBe(0);
	expect(reply.result?.[1]?.release.distribution).toBe('OpenWrt');
	expect(reply.result?.[1]?.release.version).toBe(openwrtVersion);
});

test('/ubus refuses privileged calls for the null session', async ({ request }) => {
	const reply = await ubus(request, NULL_SID, 'system', 'info');
	expect(reply.error?.code ?? reply.result?.[0]).not.toBe(0);
});

test('open event streams leave room for the apply probe', async ({ request, baseURL }) => {
	test.skip(TRANSPORT === 'poll', 'the event handler is switched off in this pass');
	const login = await ubus<{ ubus_rpc_session: string }>(request, NULL_SID, 'session', 'login', {
		username: 'root',
		password: rootPassword(),
	});
	const sid = login.result![1]!.ubus_rpc_session;
	const windows = new AbortController();
	try {
		const opened: number[] = [];
		for (let i = 0; i < 8; i++) {
			const res = await fetch(`${baseURL}/nuci/events?sid=${sid}&streams=heartbeat`, {
				signal: windows.signal,
			});
			opened.push(res.status);
		}
		// Several windows get a stream, the others are told to poll.
		expect(opened.slice(0, 3)).toEqual([200, 200, 200]);
		expect(opened.at(-1)).toBe(503);

		const probe = await fetch(`${baseURL}/nuci/probe`, {
			signal: AbortSignal.timeout(slow(5000)),
		});
		expect(probe.status).toBe(200);
	} finally {
		windows.abort();
		await ubus(request, sid, 'session', 'destroy');
	}
});
