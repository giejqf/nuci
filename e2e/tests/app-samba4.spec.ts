// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SambaStatus } from '../../apps/nuci-app-samba4/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';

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

test('Samba4: staged general/share settings, template editor, live smbd port 445 listener and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<SambaStatus>('nuci.samba4', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-samba4-' + Date.now();
	const shareDir = '/tmp/nuci-e2e-samba4-share';

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job?.running ?? false, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job?.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('samba4-start')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
mkdir -p '${shareDir}'
cp -p /etc/config/samba4 '${home}/config'
cp -p /etc/samba/smb.conf.template '${home}/template'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/samba4 stop >/dev/null 2>&1 || true
uci set samba4.@samba[0].nuci_unknown='preserved'
uci commit samba4
`);

		await login(page, 'services/samba4');
		// A share: nothing is staged before Done, [global] is not a share name.
		await page.getByTestId('samba4-share-add').click();
		await page.getByTestId('samba4-share-name').fill('global');
		await page.getByTestId('samba4-share-path').fill('relative/path');
		await page.getByTestId('samba4-share-done').click();
		await expect(page.getByText('Another share already has this name')).toBeVisible();
		await expect(page.getByText('Enter an absolute path without')).toBeVisible();
		await page.getByTestId('samba4-share-name').fill('public');
		await page.getByTestId('samba4-share-path').fill(shareDir);
		await page.getByTestId('samba4-share-done').click();
		await expect(page.getByTestId('samba4-share').getByText(shareDir)).toBeVisible();

		await page.getByRole('tab', { name: 'General' }).click();
		await page.getByTestId('samba4-workgroup').fill('NUCIGROUP');
		// "#" would end the init script's sed expression and empty smb.conf.
		await page.getByTestId('samba4-description').fill('NuCI #1');
		await expect(page.getByText('Quotation marks, brackets')).toBeVisible();
		await page.getByTestId('samba4-description').fill('NuCI Samba4 Lab');

		await apply();

		// Edit template directly
		await page.getByRole('tab', { name: 'Template' }).click();
		const editor = page.getByTestId('samba4-template-editor');
		await expect(editor).toHaveValue(/\|WORKGROUP\|/);
		const origTmpl = await editor.inputValue();
		await editor.fill(origTmpl + '\n# nuci-samba4-e2e\n');
		await page.getByTestId('samba4-template-save').click();

		// Start real smbd and verify generated /var/etc/smb.conf + live port 445 listener
		await page.getByTestId('samba4-start').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(true);

		const smbConf = await ssh('cat /var/etc/smb.conf');
		expect(smbConf).toContain('workgroup = NUCIGROUP');
		expect(smbConf).toContain('server string = NuCI Samba4 Lab');
		expect(smbConf).toContain('[public]');
		expect(smbConf).toContain(`path = ${shareDir}`);
		expect(smbConf).toContain('# nuci-samba4-e2e');

		const uciDump = await ssh('uci show samba4');
		expect(uciDump).toContain("nuci_unknown='preserved'");

		// smbd binds the LAN address (`interfaces = br-lan`, bind interfaces only).
		await ssh(`
			for i in $(seq 20); do
				nc 192.168.1.1 445 </dev/null >/dev/null 2>&1 && exit 0
				sleep 1
			done
			exit 1
		`);

		// Boot toggle & stop
		const bootBtn = page.getByTestId(initial.enabled ? 'samba4-disable' : 'samba4-enable');
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);

		await page.getByTestId('samba4-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/samba4 stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/samba4; fi
if [ -f '${home}/template' ]; then cp -p '${home}/template' /etc/samba/smb.conf.template; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/samba4 ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/samba4 start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}' '${shareDir}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'samba4',
	route: 'services/samba4',
	username: 'nucismb4view',
	ready: 'samba4-share',
	control: { object: 'nuci.samba4', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{ object: 'nuci.samba4', method: 'write_template', args: { content: '[global]\n' } },
	],
	config: {
		name: 'samba4',
		section: '@samba[0]',
		option: 'workgroup',
		value: 'DENIED',
	},
});
