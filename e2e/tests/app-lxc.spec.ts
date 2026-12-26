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
		await page.getByTestId('lxc-config-text').fill('x'.repeat(8193));
		await expect(page.getByTestId('lxc-config-save')).toBeDisabled();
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
		await page.getByTestId('lxc-confirm-cancel').click();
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
		await expect(page.getByTestId('lxc-containers')).toBeVisible();
		await page.getByTestId('lxc-space').fill('49999');
		await page.getByTestId('lxc-space').blur();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('lxc-space').fill(next);
		await page.getByTestId('lxc-space').blur();
		expect(await root.uci.getAll('lxc')).toEqual(before);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect((await root.uci.getAll('lxc'))[section['.name']]?.min_space).toBe(next);
	} finally {
		ssh(`if test -f '${backup}'; then mv '${backup}' /etc/config/lxc; fi\n`);
		await root.session.logout();
	}
});

test('LXC loads an image list, creates its first container and reports a failed start', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_LXC_LAB, 'Requires native LXC tooling on the disposable router.');
	test.setTimeout(slow(240000));
	const name = 'nuci-lxc-image-' + Date.now();
	const folder = '/srv/' + name;
	const stub = '/tmp/' + name;
	const root = createRpc({ endpoint, storage: null });
	await root.session.login('root', rootPassword());
	const status = () => root.client.call<Status>('nuci.lxc', 'status');
	try {
		// A small image server on the router: nothing is fetched from outside.
		ssh(`set -eu
test ! -e '${folder}'
umask 077
mkdir -p '${stub}/www/meta/1.0' '${stub}/www/images/alpine' '${stub}/meta'
cd '${stub}'
cp -p /etc/lxc/lxc.conf lxc.conf
cp -p /etc/config/lxc lxc.uci
cat /etc/ssl/certs/ca-certificates.crt > ca.crt
sed '/^[[:space:]]*lxc[.]lxcpath[[:space:]]*=/d' lxc.conf > /etc/lxc/lxc.conf
printf '%s\\n' 'lxc.lxcpath = ${folder}/containers' >> /etc/lxc/lxc.conf
px5g selfsigned -days 30 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -keyout key -out crt -subj /CN=localhost 2>/dev/null
cat crt >> /etc/ssl/certs/ca-certificates.crt
for part in bin etc lib sbin; do mkdir -p "root/$part"; done
cp /bin/busybox root/bin/
echo 3.99.0 > root/etc/alpine-release
(cd root; tar cf - .) | xz -1 > www/images/alpine/rootfs.tar.xz
printf '%s\\n' 'lxc.include = /usr/share/lxc/config/common.conf' 'lxc.arch = linux64' > meta/config
(cd meta; tar cf - .) | xz -1 > www/images/alpine/meta.tar.xz
case "$(uname -m)" in x86_64) arch=amd64 ;; *) arch=arm64 ;; esac
{
	i=0
	while [ $i -lt 300 ]; do echo "distro$i;current;$arch;default;20261201_13:00;/none"; i=$((i + 1)); done
	echo "alpine;3.99;$arch;default;20261201_13:00;/images/alpine"
} | sort > www/meta/1.0/index-system
chmod -R a+rX '${stub}/www' && chmod 711 '${stub}'
uci set lxc.@lxc[0].url=localhost:8443
uci commit lxc
uhttpd -f -h '${stub}/www' -s 127.0.0.1:8443 -C crt -K key >/dev/null 2>&1 </dev/null &
echo $! > pid
`);
		await login(page, route);
		await page.getByTestId('lxc-catalog').click();
		const image = page.getByTestId('lxc-image');
		// The first entry of a list that is longer than the end of a job's log.
		await expect(image.locator('option', { hasText: 'alpine 3.99 default' })).toHaveCount(1, {
			timeout: slow(90000),
		});
		await expect(image.locator('option', { hasText: /Downloading|DIST/ })).toHaveCount(0);
		await image.selectOption('alpine 3.99 default');
		await expect(page.getByTestId('lxc-release')).toHaveValue('3.99');
		await page.getByTestId('lxc-name').fill('-bad');
		await expect(page.getByTestId('lxc-create')).toBeDisabled();
		await page.getByTestId('lxc-name').fill(name);
		await page.getByTestId('lxc-create').click();
		await expect
			.poll(
				async () => {
					const now = await status();
					return (
						!now.job.running &&
						now.job.rc === 0 &&
						now.containers.some((row) => row.name === name && row.state === 'STOPPED')
					);
				},
				{ timeout: slow(180000) },
			)
			.toBe(true);
		ssh(`grep -qx 3.99.0 '${folder}/containers/${name}/rootfs/etc/alpine-release'`);

		// The image has no init: the failure is shown with what LXC printed.
		await page.getByTestId('lxc-start-' + name).click();
		await expect(page.getByTestId('lxc-failed')).toBeVisible({ timeout: slow(60000) });
		await expect(page.getByTestId('lxc-output')).toContainText('lxc-start');
	} finally {
		ssh(`if test -d '${stub}'; then
	test ! -f '${stub}/pid' || kill "$(cat '${stub}/pid')" 2>/dev/null || true
	if test -d '${folder}/containers/${name}'; then lxc-destroy -n '${name}' || true; fi
	if test -s '${stub}/ca.crt'; then cat '${stub}/ca.crt' > /etc/ssl/certs/ca-certificates.crt; fi
	cp -p '${stub}/lxc.conf' /etc/lxc/lxc.conf
	cp -p '${stub}/lxc.uci' /etc/config/lxc
	rm -rf '${stub}' /var/cache/lxc/download/alpine/3.99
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
			await expect(page.getByTestId('lxc-containers')).toBeVisible();
			await expect(page.getByTestId('lxc-repository')).toBeEditable();
			await expect(page.getByTestId('lxc-root-only')).toBeVisible();
			await expect(page.getByTestId('lxc-catalog')).toHaveCount(0);
			await expect(page.getByTestId('lxc-create')).toHaveCount(0);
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
	ready: 'lxc-containers',
	readonlyControls: ['lxc-create', 'lxc-catalog'],
	control: { object: 'nuci.lxc', method: 'action', args: { name: 'missing', action: 'start' } },
	extraDenied: [{ object: 'nuci.lxc', method: 'config_get', args: { name: 'missing' } }],
	config: { name: 'lxc', section: 'settings', option: 'url', value: 'denied.example' },
});
