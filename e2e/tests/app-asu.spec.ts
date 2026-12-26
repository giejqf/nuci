// SPDX-License-Identifier: Apache-2.0
// Attended sysupgrade up to, but without, the flash: the real owut against the
// stand-in for the build service. upgrade.spec.ts installs an image.
import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRpc } from '../../packages/rpc/src/index';
import type { AsuStatus } from '../../apps/nuci-app-asu/src/api';
import { appChecks } from '../lib/app-coverage';
import { startAsuStub, type AsuStub } from '../lib/asu-stub';
import { openwrtVersion } from '../lib/firmware';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
// One port per lab, so labs next to each other do not clash.
const PORT = Number(process.env.NUCI_HTTP_PORT ?? 8080) + 10000;

test('asu: check, package changes, download, a failed build and a missing package', async ({
	page,
}) => {
	test.setTimeout(slow(600_000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<AsuStatus>('nuci.asu', 'status');
	const { packages: installed } = await rpc.client.call<{ packages: Record<string, string> }>(
		'rpc-sys',
		'packagelist',
		{ all: true },
	);
	const before = await rpc.uci.get('attendedsysupgrade', 'server', 'url');
	const dir = mkdtempSync(join(tmpdir(), 'nuci-asu-'));
	// No firmware, and never installed.
	const image = join(dir, 'openwrt-nuci-test-combined-efi.img.gz');
	writeFileSync(image, randomBytes(65536));
	const serve = (packages: Record<string, string>) =>
		startAsuStub({
			port: PORT,
			publicHost: '10.0.2.2', // the host, seen from the QEMU guest
			image,
			from: openwrtVersion,
			to: '25.12.99',
			installed: packages,
		});
	const clean = () => rpc.file.exec('/bin/rm', ['-rf', '/tmp/nuci-asu', '/tmp/nuci-jobs/asu']);
	const result = page.getByTestId('asu-result');
	const check = async () => {
		await page.getByTestId('asu-check').click();
		await expect(result).toBeVisible({ timeout: slow(120_000) });
	};
	let stub: AsuStub | undefined = await serve(installed);
	try {
		await clean();
		await login(page, 'system/upgrade');
		const server = page.getByTestId('asu-server');
		await server.fill('sysupgrade.openwrt.org');
		await server.blur();
		await expect(server).toHaveAttribute('aria-invalid', 'true');
		await server.fill(stub.url);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(60_000) });

		await check();
		await expect(result).toContainText('can be upgraded to 25.12.99');
		await expect(page.getByTestId('asu-current')).toContainText(`OpenWrt ${openwrtVersion}`);
		await expect(page.getByTestId('asu-target').locator('option')).toHaveText([
			'Newest of this series',
			'OpenWrt 25.12.99',
		]);
		await page.getByTestId('asu-changes-open').click();
		const changes = page.getByTestId('asu-changes');
		await expect(changes.getByRole('row').filter({ hasText: 'base-files' })).toBeVisible();
		await changes.getByRole('button', { name: 'Close', exact: true }).click();

		const accept = page.getByTestId('asu-accept');
		if (await accept.count()) {
			await expect(page.getByTestId('asu-download')).toBeDisabled();
			await accept.check();
		}
		const download = page.getByTestId('asu-download');
		await download.click();
		const install = page.getByTestId('asu-install');
		await expect(install).toContainText('Install 25.12.99', { timeout: slow(120_000) });
		expect((await status()).image).toMatchObject({ version: '25.12.99', size: 65536 });
		// Nothing is written before the confirmation.
		await install.click();
		const confirm = page.getByTestId('asu-confirm');
		await expect(confirm).toBeVisible();
		await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(confirm).toBeHidden();

		// No build service: the output is shown and the previous image is gone.
		const request = stub.builds.at(-1) as { packages?: string[]; packages_versions?: object };
		await stub.close();
		stub = undefined;
		await download.click();
		await expect(page.getByTestId('asu-job-failed')).toBeVisible({ timeout: slow(120_000) });
		await expect(page.getByTestId('asu-log')).toContainText('ERROR');
		await expect(install).toHaveCount(0);
		expect((await status()).image).toBeNull();
		await expect(rpc.client.call('nuci.asu', 'install')).rejects.toThrow();

		// NuCI's packages are not built by the service; their dependencies are.
		const requested = request.packages ?? Object.keys(request.packages_versions ?? {});
		expect(request).toMatchObject({ target: 'armsr/armv8', version: '25.12.99' });
		expect(requested.filter((name) => /^(rpcd-mod-)?nuci/.test(name))).toEqual([]);

		// Arguments reach a shell script: one line, release characters only.
		for (const version of [`${openwrtVersion}\n-V`, '-V', '25.12.99; reboot'])
			for (const method of ['check', 'download'])
				await expect(
					rpc.client.call('nuci.asu', method, { version }),
					`${method} ${version}`,
				).rejects.toThrow();

		// A package the new release lacks blocks the upgrade.
		const { owut: _, ...rest } = installed;
		stub = await serve(rest);
		await check();
		await expect(page.getByTestId('asu-missing')).toContainText('owut');
		await expect(page.getByTestId('asu-download')).toHaveCount(0);
		await expect(
			rpc.client.call('nuci.asu', 'download', { version: '25.12.99' }),
		).rejects.toThrow();
	} finally {
		await stub?.close();
		await clean();
		await rpc.uci.set('attendedsysupgrade', 'server', { url: String(before) });
		await rpc.uci.apply(false).catch(() => {}); // nothing to apply when the test failed early
		await rpc.session.logout();
		rmSync(dir, { recursive: true });
	}
});

appChecks({
	id: 'asu',
	route: 'system/upgrade',
	username: 'nuciasuview',
	ready: 'asu-server',
	control: { object: 'nuci.asu', method: 'check', args: {} },
	extraDenied: [
		{ object: 'nuci.asu', method: 'download', args: { version: '25.12.99' } },
		{ object: 'nuci.asu', method: 'install', args: {} },
	],
	config: {
		name: 'attendedsysupgrade',
		section: 'server',
		option: 'url',
		value: 'http://192.0.2.1',
	},
});
