// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-lxc/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login, loginAs } from '../lib/ui';
import { slow } from '../lib/timing';

const route = 'services/lxc';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? 8080}/ubus`;
const port = Number(process.env.NUCI_SSH_PORT ?? 2222);
function ssh(script: string) {
	try {
		return execFileSync(
			'bash',
			['-c', `. tools/qemu/common.sh\nNUCI_SSH_PORT=${port}\nlab_ssh 'sh -s'`],
			{
				cwd: fileURLToPath(new URL('../..', import.meta.url)),
				input: script,
				encoding: 'utf8',
				timeout: 90000,
			},
		);
	} catch (error) {
		const result = error as { status?: number; stdout?: string; stderr?: string };
		throw new Error(
			`Router fixture exited ${result.status}: ${result.stderr ?? ''} ${result.stdout ?? ''}`,
			{ cause: error },
		);
	}
}

test('LXC manages a real container and replaces its stopped configuration', async ({ page }) => {
	test.skip(!process.env.NUCI_LXC_LAB, 'Requires native LXC tooling on the disposable router.');
	test.setTimeout(slow(240000));
	const name = 'nuci-lxc-e2e-' + Date.now();
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const state = async () =>
		(await rpc.client.call<Status>('nuci.lxc', 'status')).containers.find(
			(c) => c.name === name,
		)?.state;
	try {
		ssh(`set -eu
n=${name}
p=/srv/lxc/$n
test ! -e "$p"
lxc-create -n "$n" -t none </dev/null
mkdir -p "$p/rootfs/bin" "$p/rootfs/etc" "$p/rootfs/sbin" "$p/rootfs/lib"
cp /bin/busybox "$p/rootfs/bin/"
cp -L /lib/ld-musl-*.so.1 /lib/libgcc_s.so.1 "$p/rootfs/lib/"
cat > "$p/rootfs/sbin/init" <<'INIT'
#!/bin/busybox sh
trap 'exit 0' PWR TERM INT
while true; do /bin/busybox sleep 1; done
INIT
chmod 755 "$p/rootfs/sbin/init"
printf '%s\\n' "lxc.uts.name = $n" "lxc.net.0.type = empty" "lxc.rootfs.path = dir:$p/rootfs" "lxc.mount.auto = proc:mixed sys:ro" > "$p/config"
`);
		await login(page, route);
		await expect(page.getByTestId('lxc-row-' + name)).toContainText('Stopped');
		await expect(page.getByTestId('lxc-edit-' + name)).toBeEnabled();
		await page.getByTestId('lxc-edit-' + name).click();
		const text = await page.getByTestId('lxc-config-text').inputValue();
		await page.getByTestId('lxc-config-text').fill(text + '# NuCI browser edit\n');
		await page.getByTestId('lxc-config-save').click();
		await expect(page.getByTestId('lxc-config')).toBeHidden();
		expect(ssh('tail -1 /srv/lxc/' + name + '/config\n')).toContain('# NuCI browser edit');
		await page.getByTestId('lxc-start-' + name).click();
		await expect.poll(state, { timeout: slow(30000) }).toBe('RUNNING');
		await page.getByTestId('lxc-freeze-' + name).click();
		await expect.poll(state, { timeout: slow(30000) }).toBe('FROZEN');
		await page.getByTestId('lxc-unfreeze-' + name).click();
		await expect.poll(state, { timeout: slow(30000) }).toBe('RUNNING');
		await page.getByTestId('lxc-stop-' + name).click();
		await expect.poll(state, { timeout: slow(45000) }).toBe('STOPPED');
		await page.getByTestId('lxc-destroy-' + name).click();
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(await state()).toBe('STOPPED');
		await page.getByTestId('lxc-destroy-' + name).click();
		await page.getByTestId('lxc-confirm-action').click();
		await expect.poll(state, { timeout: slow(30000) }).toBeUndefined();
	} finally {
		ssh(
			`if test -d /srv/lxc/${name}; then lxc-stop -k -n ${name} >/dev/null 2>&1 || true; lxc-destroy -n ${name}; fi\n`,
		);
		await rpc.session.logout();
	}
});

test('LXC stages repository thresholds through the host apply flow', async ({ page }) => {
	test.skip(!process.env.NUCI_LXC_LAB, 'Requires a disposable router.');
	const root = createRpc({ endpoint, storage: null });
	await root.session.login('root', rootPassword());
	const backup = '/tmp/nuci-lxc-uci-' + Date.now();
	try {
		ssh(`set -eu\numask 077\ncp -p /etc/config/lxc '${backup}'\n`);
		const before = await root.uci.getAll('lxc');
		const section = Object.values(before).find((row) => row['.type'] === 'lxc')!;
		const next = section.min_space === '110000' ? '120000' : '110000';
		await login(page, route);
		await expect(page.getByTestId('lxc-ready')).toBeVisible();
		await page.getByLabel('Minimum free container storage (KiB)').fill(next);
		expect(await root.uci.getAll('lxc')).toEqual(before);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect((await root.uci.getAll('lxc'))[section['.name']]?.min_space).toBe(next);
	} finally {
		ssh(`if test -f '${backup}'; then mv '${backup}' /etc/config/lxc; fi\n`);
		await root.session.logout();
	}
});

test('LXC creates its first container from the native image catalog', async ({ page }) => {
	test.skip(
		!process.env.NUCI_LXC_LAB,
		'Requires the router and access to its configured image repository.',
	);
	test.setTimeout(slow(240000));
	const name = 'nuci-lxc-image-' + Date.now();
	const folder = '/srv/' + name;
	const backup = '/tmp/' + name + '.conf';
	const root = createRpc({ endpoint, storage: null });
	await root.session.login('root', rootPassword());
	try {
		ssh(`set -eu
test ! -e '${folder}'
umask 077
cp -p /etc/lxc/lxc.conf '${backup}'
sed '/^[[:space:]]*lxc[.]lxcpath[[:space:]]*=/d' '${backup}' > /etc/lxc/lxc.conf
printf '%s\\n' 'lxc.lxcpath = ${folder}/containers' >> /etc/lxc/lxc.conf
`);
		await login(page, route);
		await page.getByTestId('lxc-catalog').click();
		const catalog = page.getByRole('combobox', { name: 'Select an image' });
		const alpine = catalog
			.locator('option')
			.filter({ hasText: /^alpine .* default$/ })
			.first();
		await expect(alpine).toHaveCount(1, { timeout: slow(90000) });
		await expect(catalog.locator('option').filter({ hasText: /Downloading|DIST/ })).toHaveCount(
			0,
		);
		await catalog.selectOption({ label: (await alpine.innerText()).trim() });
		await page.getByTestId('lxc-name').fill(name);
		await page.getByTestId('lxc-create').click();
		await expect
			.poll(
				async () => {
					const status = await root.client.call<Status>('nuci.lxc', 'status');
					return (
						!status.job.running &&
						status.job.rc === 0 &&
						status.containers.some(
							(row) => row.name === name && row.state === 'STOPPED',
						)
					);
				},
				{ timeout: slow(180000) },
			)
			.toBe(true);
		ssh(`test -s '${folder}/containers/${name}/rootfs/etc/alpine-release'`);
	} finally {
		ssh(`if test -f '${backup}'; then
	if test -d '${folder}/containers/${name}'; then lxc-destroy -n '${name}' || true; fi
	mv '${backup}' /etc/lxc/lxc.conf
	rmdir '${folder}/containers' '${folder}' 2>/dev/null || true
fi
`);
		await root.session.logout();
	}
});

test('LXC requires root even when the administration ACL is delegated', async ({ page }) => {
	const root = createRpc({ endpoint, storage: null });
	const operator = createRpc({ endpoint, storage: null });
	const username = 'nucilxcadmin';
	const password = 'NuCI-LXC-operator-test-1';
	await root.session.login('root', rootPassword());
	try {
		await root.nuci.users.create({
			username,
			password,
			read: ['nuci-base', 'nuci-uci', 'nuci-app-lxc', 'nuci-app-lxc-admin'],
			write: ['nuci-app-lxc-admin'],
		});
		try {
			await operator.session.login(username, password);
			await expect(operator.client.call('nuci.lxc', 'status')).resolves.toBeDefined();
			await loginAs(page, username, password, route);
			await expect(page.getByTestId('lxc-ready')).toBeVisible();
			await expect(page.getByTestId('lxc-repository')).toBeEditable();
			await expect(page.getByTestId('lxc-catalog')).toBeDisabled();
			await expect(page.getByTestId('lxc-create')).toBeDisabled();
			for (const [method, args] of [
				['details', {}],
				['config_get', { name: 'missing' }],
				['action', { name: 'missing', action: 'start' }],
			] as const) {
				const denial = await operator.client
					.call('nuci.lxc', method, args)
					.catch((error: unknown) => error);
				expect(isRpcError(denial) && denial.isPermissionDenied).toBe(true);
			}
		} finally {
			await operator.session.logout();
			await root.nuci.users.delete(username);
		}
	} finally {
		await root.session.logout();
	}
});

appChecks({
	id: 'lxc',
	route,
	username: 'nucivlxc',
	ready: 'lxc-ready',
	readonlyControls: ['lxc-create', 'lxc-catalog'],
	control: { object: 'nuci.lxc', method: 'action', args: { name: 'missing', action: 'start' } },
	extraDenied: [{ object: 'nuci.lxc', method: 'config_get', args: { name: 'missing' } }],
	config: { name: 'lxc', section: 'settings', option: 'url', value: 'denied.example' },
});
