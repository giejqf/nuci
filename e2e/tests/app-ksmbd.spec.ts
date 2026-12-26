// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status, Template } from '../../apps/nuci-app-ksmbd/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function ssh(script: string) {
	const port = Number(process.env.NUCI_SSH_PORT ?? '2222');
	return execFileSync(
		'bash',
		['-c', `. tools/qemu/common.sh\nNUCI_SSH_PORT=${port}\nlab_ssh 'sh -s'`],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: script,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
test('ksmbd: staged shares, real guest/authenticated SMB, read-only enforcement and template regeneration', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.ksmbd', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-ksmbd-' + Date.now();
	await stopService(rpc, 'nuci.ksmbd');
	let created = false;
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('ksmbd-running')).toBeVisible();
	}
	async function done() {
		await page.getByTestId('ksmbd-shares-done').click();
		await expect(page.getByTestId('ksmbd-shares-editor')).toBeHidden();
	}
	async function run(action: string) {
		await rpc.client.call('nuci.ksmbd', 'service', { action });
		await expect.poll(async () => (await status()).job.running).toBe(false);
		if (action === 'stop') await expect.poll(async () => (await status()).running).toBe(false);
	}
	const guest = (commands: string) =>
		ssh(`smbclient -s /dev/null //192.168.1.1/NuCIShare -N -U nuci-guest -c '${commands}'\n`);
	const auth = (commands: string) =>
		ssh(`smbclient -s /dev/null //192.168.1.1/NuCIShare -A '${home}/auth' -c '${commands}'\n`);
	try {
		ssh(`set -eu
umask 077
mkdir -m 755 '${home}'
cp -p /etc/config/ksmbd '${home}/config'
cp -p /etc/ksmbd/ksmbd.conf.template '${home}/template'
if test -e /etc/ksmbd/ksmbdpwd.db; then cp -p /etc/ksmbd/ksmbdpwd.db '${home}/pwddb'; fi
! grep -q '^nucismbtest:' /etc/passwd
cat > '${home}/auth' <<'AUTH'
username = nucismbtest
password = NuCI-SMB-fixture-1
AUTH
chmod 600 '${home}/auth'
mkdir -m 777 '${home}/share'
echo 'owned download bytes' > '${home}/share/read.txt'
echo 'owned upload bytes' > '${home}/input.txt'
chmod 644 '${home}/share/read.txt' '${home}/input.txt'
for config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'
cat > /etc/config/ksmbd <<'CFG'
config globals globals
 option interface 'lan'
 option workgroup 'WORKGROUP'
 option description 'NuCI SMB fixture'
 option allow_guest_ipc '1'
CFG
`);
		await rpc.nuci.users.create({
			username: 'nucismbtest',
			password: 'NuCI-SMB-system-fixture-1',
			read: ['nuci-app-ksmbd'],
			write: [],
		});
		created = true;
		ssh(
			`printf '%s\n%s\n' 'NuCI-SMB-fixture-1' 'NuCI-SMB-fixture-1' | /usr/sbin/ksmbd.adduser -a nucismbtest > '${home}/adduser.log' 2>&1\n`,
		);
		// The page offers one of enable / disable: start from a known state.
		await run('disable');
		const before = await rpc.uci.getAll('ksmbd');
		await login(page, 'services/ksmbd');
		await expect(page.getByTestId('ksmbd-running')).toBeVisible();
		await page.getByTestId('ksmbd-shares-add').click();
		await page.getByTestId('ksmbd-field-name').fill('cancelled');
		await page
			.getByTestId('ksmbd-shares-editor')
			.getByRole('button', { name: 'Cancel', exact: true })
			.click();
		expect(await rpc.uci.getAll('ksmbd')).toEqual(before);
		await page.getByTestId('ksmbd-shares-add').click();
		await page.getByTestId('ksmbd-field-name').fill('NuCIShare');
		await page.getByTestId('ksmbd-field-path').fill(home + '/share');
		await page.getByTestId('ksmbd-field-create_mask').fill('0688');
		await page.getByTestId('ksmbd-shares-done').click();
		await expect(page.getByText('Enter three octal digits, e.g. 0644.')).toBeVisible();
		await page.getByTestId('ksmbd-field-create_mask').fill('0640');
		await page.getByTestId('ksmbd-field-dir_mask').fill('0750');
		const dialogAxe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			dialogAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done();
		expect(await rpc.uci.getAll('ksmbd')).toEqual(before);
		await page.getByTestId('ksmbd-workgroup').fill('NUCITEST');
		await page.getByTestId('ksmbd-description').fill('Applied SMB fixture');
		const at = Date.now();
		await apply();
		expect(Date.now() - at).toBeGreaterThanOrEqual(9000);
		expect((await status()).running).toBe(false);
		await page.getByTestId('ksmbd-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		expect((await status()).accounts).toContain('nucismbtest');
		guest(`get read.txt ${home}/download.txt; put ${home}/input.txt uploaded.txt; ls`);
		ssh(
			`cmp '${home}/share/read.txt' '${home}/download.txt'\ncmp '${home}/input.txt' '${home}/share/uploaded.txt'\n`,
		);
		// Create mask 0640, tried as other users: ksmbd adds a POSIX ACL, whose mask is what
		// the group bits of the mode show (0670 with kernel 6.12.122).
		const as = (user: string, command: string) =>
			ssh(
				`start-stop-daemon -S -c ${user} -x /bin/sh -- -c '${command} 2>/dev/null && echo yes || echo no'\n`,
			).trim();
		const uploaded = `${home}/share/uploaded.txt`;
		expect(as('nobody:nogroup', `echo >> ${uploaded}`)).toBe('yes');
		expect(as('ftp:nogroup', `cat ${uploaded} > /dev/null`)).toBe('yes');
		expect(as('ftp:nogroup', `echo >> ${uploaded}`)).toBe('no');
		expect(as('ftp:ftp', `cat ${uploaded} > /dev/null`)).toBe('no');
		await page.getByRole('button', { name: 'Edit NuCIShare', exact: true }).click();
		await page.getByTestId('ksmbd-field-read_only').check();
		await done();
		const firstPid = (await status()).pid;
		await apply();
		await expect.poll(async () => (await status()).pid).not.toBe(firstPid);
		ssh(
			`if smbclient -s /dev/null //192.168.1.1/NuCIShare -N -U nuci-guest -c 'put ${home}/input.txt blocked.txt' > '${home}/denied.log' 2>&1; then exit 1; fi\ntest ! -e '${home}/share/blocked.txt'\n`,
		);
		guest('ls');
		await page.getByRole('button', { name: 'Edit NuCIShare', exact: true }).click();
		await page.getByTestId('ksmbd-field-read_only').uncheck();
		await page.getByTestId('ksmbd-field-guest_ok').uncheck();
		await page.getByTestId('ksmbd-field-users').fill('nucismbtest');
		await done();
		await apply();
		ssh(
			`if smbclient -s /dev/null //192.168.1.1/NuCIShare -N -U nuci-guest -c ls > '${home}/denied.log' 2>&1; then exit 1; fi\n`,
		);
		auth(
			`put ${home}/input.txt authenticated.txt; get authenticated.txt ${home}/authenticated-download.txt`,
		);
		ssh(`cmp '${home}/input.txt' '${home}/authenticated-download.txt'\n`);
		// Direct template saves wait for explicit Restart, preserve placeholders and guard stale content.
		await page.getByTestId('ksmbd-template-load').click();
		const template = await rpc.client.call<Template>('nuci.ksmbd', 'template_get');
		const broken = await rpc.client
			.call('nuci.ksmbd', 'template_set', {
				text: template.text.replace('|NAME|', 'deleted'),
				revision: template.revision,
			})
			.catch((e) => e);
		expect(isRpcError(broken) && broken.code === 2).toBe(true);
		const changed =
			template.text.replace('ipc timeout = 20', 'ipc timeout = 25') +
			'\n# NuCI browser template fixture\n';
		const oldPid = (await status()).pid;
		await page.getByTestId('ksmbd-template-text').fill(changed);
		await page.getByTestId('ksmbd-template-save').click();
		await expect(page.getByTestId('ksmbd-template-save')).toBeDisabled();
		expect((await status()).pid).toBe(oldPid);
		const stale = await rpc.client
			.call('nuci.ksmbd', 'template_set', {
				text: template.text,
				revision: template.revision,
			})
			.catch((e) => e);
		expect(isRpcError(stale) && stale.code === 2).toBe(true);
		await page.getByTestId('ksmbd-restart').click();
		await expect.poll(async () => (await status()).pid).not.toBe(oldPid);
		await expect.poll(async () => (await status()).running).toBe(true);
		expect(ssh('cat /var/etc/ksmbd/ksmbd.conf\n')).toContain('ipc timeout = 25');
		auth('ls');
		await page.getByTestId('ksmbd-enable').click();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('ksmbd-disable').click();
		await expect.poll(async () => (await status()).boot).toBe(false);
		await run('stop');
		await page.getByTestId('ksmbd-description').fill('Applied while stopped');
		await apply();
		expect((await status()).running).toBe(false);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		ssh(`set -e
if test -f '${home}/config';then cp -p '${home}/config' /etc/config/ksmbd;fi
if test -f '${home}/template';then cp -p '${home}/template' /etc/ksmbd/ksmbd.conf.template;fi
if test -f '${home}/pwddb';then cp -p '${home}/pwddb' /etc/ksmbd/ksmbdpwd.db;else rm -f /etc/ksmbd/ksmbdpwd.db;fi
rm -rf '${home}'
`);
		if (created) await rpc.nuci.users.delete('nucismbtest');
		await rpc.session.logout();
	}
});
appChecks({
	id: 'ksmbd',
	route: 'services/ksmbd',
	username: 'nucivksmbd',
	ready: 'ksmbd-running',
	readonlyControls: [
		'ksmbd-start',
		'ksmbd-stop',
		'ksmbd-restart',
		'ksmbd-enable',
		'ksmbd-disable',
		'ksmbd-shares-add',
		'ksmbd-guest-ipc',
		'ksmbd-legacy',
	],
	control: { object: 'nuci.ksmbd', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.ksmbd',
			method: 'template_set',
			args: { text: 'denied', revision: 'absent' },
		},
	],
	config: { name: 'ksmbd', section: 'globals', option: 'description', value: 'denied' },
});
