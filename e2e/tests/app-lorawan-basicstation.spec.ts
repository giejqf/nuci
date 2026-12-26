// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status, Log } from '../../apps/nuci-app-lorawan-basicstation/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login, loginAs } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`,
	route = 'services/lorawan-basicstation',
	lab = process.env.NUCI_BASICSTATION_LAB ?? '/tmp/nuci-basicstation-lab',
	token = 'Authorization: Bearer nuci-basicstation-public-fixture-token';
interface LnsEvent {
	path: string;
	payload: { msgtype?: string; router?: string };
	tokenMatched: boolean;
	clientAuthenticated: boolean;
}
const events = async (): Promise<LnsEvent[]> =>
	(await (await fetch('http://127.0.0.1:8998/events')).json()) as LnsEvent[];
async function reset() {
	await fetch('http://127.0.0.1:8998/reset');
}
function ssh(script: string) {
	return execFileSync(
		'bash',
		[
			'-c',
			`. tools/qemu/common.sh\nNUCI_SSH_PORT=${Number(process.env.NUCI_SSH_PORT ?? 2222)}\nlab_ssh 'sh -s'`,
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: script,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
async function fixture() {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.basicstation', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-basicstation-' + Date.now();
	async function run(action: string) {
		await rpc.client.call('nuci.basicstation', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
		if (['start', 'stop', 'restart'].includes(action))
			await expect
				.poll(async () => (await status()).running, { timeout: slow(15000) })
				.toBe(action !== 'stop');
	}
	ssh(
		`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/basicstation '${home}/config'\nif test -d /tmp/basicstation;then cp -pr /tmp/basicstation '${home}/runtime';fi\nif test -d /etc/nuci-basicstation/certificates;then cp -pr /etc/nuci-basicstation/certificates '${home}/certificates';fi\nfor c in network firewall dhcp uhttpd;do sha256sum "/etc/config/$c";done > '${home}/core.sha'\nuci set basicstation.auth.addr=localhost\nuci set basicstation.auth.port=8887\nuci commit basicstation\n`,
	);
	async function cleanup() {
		await run('stop').catch(() => {});
		ssh(
			`set -e\ncp -p '${home}/config' /etc/config/basicstation\nrm -rf /tmp/basicstation\nif test -d '${home}/runtime';then cp -pr '${home}/runtime' /tmp/basicstation;fi\nrm -rf /etc/nuci-basicstation/certificates\nif test -d '${home}/certificates';then cp -pr '${home}/certificates' /etc/nuci-basicstation/certificates;fi\nsha256sum -c '${home}/core.sha' >/dev/null\nrm -rf '${home}'\n`,
		);
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		if (initial.running) await run('start');
		await rpc.session.logout();
	}
	return { rpc, status, run, cleanup };
}
async function apply(page: Page) {
	await page.getByTestId('apply-apply').click();
	await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	await expect(page.getByTestId('bst-ready')).toBeVisible();
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
/** Opens the dialog of a stored entry of the list `bst-<type>`. */
async function edit(page: Page, type: string, id: string) {
	await page
		.locator(`[data-testid="bst-${type}"] tr[data-section="${id}"] button`)
		.first()
		.click();
}
async function remove(page: Page, type: string, id: string) {
	await page
		.locator(`[data-testid="bst-${type}"] tr[data-section="${id}"]`)
		.getByRole('button', { name: /^Delete/ })
		.click();
}
async function done(page: Page, type: string) {
	await page.getByTestId(`bst-${type}-done`).click();
	await expect(page.getByTestId(`bst-${type}-editor`)).toBeHidden();
}
async function connection(predicate: (e: LnsEvent) => boolean) {
	await expect
		.poll(async () => (await events()).some(predicate), { timeout: slow(60000) })
		.toBe(true);
}
async function permissions() {
	const output = ssh(
		"ucode - <<'UCODE'\nimport {lstat,glob} from 'fs';for(let p in ['/etc/config/basicstation','/tmp/basicstation',...(glob('/tmp/basicstation/*')??[])]){let s=lstat(p);if(s?.type=='file'&&(s.perm.other_read||s.perm.group_write||s.perm.other_write)||s?.type=='directory'&&(s.perm.group_exec||s.perm.other_exec)){print(p,' ',sprintf('%o',s.mode%512));}}\nUCODE\n",
	);
	expect(output.trim()).toBe('');
}
test('Basic Station: actual LNS discovery/version, staged radio/RSSI/gain references and private native runtime', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_BASICSTATION_TEST, 'Requires basicstation-lab.sh fixture.');
	test.setTimeout(slow(360000));
	const f = await fixture();
	try {
		await f.run('stop');
		await reset();
		await login(page, route);
		await expect(page.getByTestId('bst-ready')).toBeVisible();
		const before = await f.rpc.uci.getAll('basicstation');
		await tab(page, 'Server');
		await edit(page, 'auth', 'auth');
		await page.getByTestId('bst-field-addr').fill('cancelled.example');
		await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(await f.rpc.uci.getAll('basicstation')).toEqual(before);
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await edit(page, 'auth', 'auth');
		await page.getByTestId('bst-field-addr').fill('10.0.2.2');
		await page.getByTestId('bst-field-port').fill('65536');
		await page.getByTestId('bst-auth-done').click();
		await expect(page.getByTestId('bst-field-port')).toHaveAttribute('aria-invalid', 'true');
		await page.getByTestId('bst-field-port').fill('8998');
		await page.getByTestId('bst-field-mode').selectOption('no');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done(page, 'auth');
		expect(await f.rpc.uci.getAll('basicstation')).toEqual(before);
		await apply(page);
		expect((await f.status()).running).toBe(false);
		await f.run('start');
		await connection((e) => e.path === '/mux' && e.payload.msgtype === 'version');
		await permissions();
		expect((await f.status()).native_running).toBe(false);
		expect((await f.status()).station_id).toMatch(/^([0-9a-f]{2}:){7}[0-9a-f]{2}$/i);
		expect((await f.status()).radio_present).toBe(false);
		await tab(page, 'Radio profiles');
		await remove(page, 'rssitcomp', 'std');
		await expect(page.getByText('This entry is in use.')).toBeVisible();
		await expect(page.locator('tr[data-section="std"]')).toBeVisible();
		await page.getByTestId('bst-rssitcomp-add').click();
		await page.getByTestId('bst-rssitcomp-name').fill('auxcomp');
		await page.getByTestId('bst-field-coeff_c').fill('21.5');
		await done(page, 'rssitcomp');
		await apply(page);
		await page.getByTestId('bst-rfconf-add').click();
		await page.getByTestId('bst-rfconf-name').fill('rfconf01');
		await page.getByTestId('bst-rfconf-done').click();
		await expect(page.getByText('One profile name must not contain another.')).toBeVisible();
		await page.getByTestId('bst-rfconf-name').fill('auxrf');
		await page.getByTestId('bst-field-useRssiTcomp').selectOption('auxcomp');
		await page.getByTestId('bst-field-txEnable').check();
		await done(page, 'rfconf');
		await apply(page);
		await page.getByTestId('bst-txlut-add').click();
		await page.getByTestId('bst-field-rfPower').fill('10');
		await page.getByTestId('bst-field-pwrIdx').fill('5');
		await page
			.getByTestId('bst-field-usedBy')
			.getByRole('checkbox', { name: 'auxrf', exact: true })
			.check();
		await done(page, 'txlut');
		await apply(page);
		const gain = Object.values(await f.rpc.uci.getAll('basicstation')).find(
			(r) => r['.type'] === 'txlut' && Array.isArray(r.usedBy) && r.usedBy.includes('auxrf'),
		)!;
		await tab(page, 'Gateway');
		await page.getByTestId('bst-field-radio1').selectOption('auxrf');
		await apply(page);
		ssh(
			"ucode - <<'UCODE'\nimport {readfile} from 'fs';let r=json(readfile('/tmp/basicstation/station.conf')).radio_conf.radio_1;if(r.rssi_tcomp.coeff_c!=21.5||r.tx_gain_lut[0].rf_power!=10||r.tx_gain_lut[0].pwr_idx!=5)exit(1);\nUCODE\n",
		);
		await page.getByTestId('bst-field-radio1').selectOption('rfconf1');
		await apply(page);
		await tab(page, 'Radio profiles');
		await remove(page, 'txlut', String(gain['.name']));
		await remove(page, 'rfconf', 'auxrf');
		await remove(page, 'rssitcomp', 'auxcomp');
		await expect(page.locator('tr[data-section="auxcomp"]')).toHaveCount(0);
		await apply(page);
		await f.run('disable');
		expect((await f.status()).boot).toBe(false);
		await f.run('enable');
		expect((await f.status()).boot).toBe(true);
	} finally {
		await f.cleanup();
	}
});
test('Basic Station: public certificates, server TLS, native token, mutual TLS and CUPS with redacted logs', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_BASICSTATION_TEST, 'Requires basicstation-lab.sh fixture.');
	test.setTimeout(slow(360000));
	const f = await fixture();
	try {
		await f.run('stop');
		await reset();
		await login(page, route);
		await expect(page.getByTestId('bst-ready')).toBeVisible();
		const before = await f.rpc.uci.getAll('basicstation');
		await tab(page, 'Server');
		await page.getByTestId('bst-cert-trust').setInputFiles(lab + '/ca.crt');
		await page.getByTestId('bst-upload-trust').click();
		await expect(page.getByTestId('bst-show-trust')).toBeVisible();
		expect(await f.rpc.uci.getAll('basicstation')).toEqual(before);
		const ca = await f.rpc.client.call<{ path: string; text: string }>(
			'nuci.basicstation',
			'certificate_get',
			{ kind: 'trust' },
		);
		expect(ca.text).toContain('BEGIN CERTIFICATE');
		await edit(page, 'auth', 'auth');
		await page.getByTestId('bst-field-addr').fill('10.0.2.2');
		await page.getByTestId('bst-field-port').fill('8999');
		await page.getByTestId('bst-field-mode').selectOption('server');
		await done(page, 'auth');
		await apply(page);
		await f.run('start');
		await connection(
			(e) => e.path === '/mux' && e.payload.msgtype === 'version' && !e.clientAuthenticated,
		);
		await permissions();
		await reset();
		await edit(page, 'auth', 'auth');
		await page.getByTestId('bst-field-mode').selectOption('serverAndClientToken');
		await page.getByTestId('bst-field-token').fill(token);
		await done(page, 'auth');
		await apply(page);
		await connection(
			(e) => e.path === '/mux' && e.payload.msgtype === 'version' && e.tokenMatched,
		);
		await tab(page, 'Server');
		await page.getByTestId('bst-cert-crt').setInputFiles(lab + '/client.crt');
		await page.getByTestId('bst-upload-crt').click();
		await expect(page.getByTestId('bst-show-crt')).toBeVisible();
		await reset();
		await edit(page, 'auth', 'auth');
		await page.getByTestId('bst-field-mode').selectOption('serverAndClient');
		// This mode is refused while the station has no key.
		await page.getByTestId('bst-auth-done').click();
		await expect(page.getByTestId('bst-auth-editor')).toBeVisible();
		await page.getByTestId('bst-key-file').setInputFiles(lab + '/client.crt');
		await expect(page.getByText('Choose a PEM private key', { exact: false })).toBeVisible();
		await page.getByTestId('bst-key-file').setInputFiles(lab + '/client.key');
		await expect(
			page.getByText('A key is set. Choose a file to replace it.', { exact: true }),
		).toBeVisible();
		await done(page, 'auth');
		await apply(page);
		await connection(
			(e) => e.path === '/mux' && e.payload.msgtype === 'version' && e.clientAuthenticated,
		);
		await permissions();
		expect(JSON.stringify(await f.status())).not.toContain(token);
		expect(JSON.stringify(await f.status())).not.toContain('BEGIN PRIVATE KEY');
		await reset();
		await edit(page, 'auth', 'auth');
		await page.getByTestId('bst-field-cred').selectOption('cups');
		await page.getByTestId('bst-field-mode').selectOption('serverAndClientToken');
		await done(page, 'auth');
		await apply(page);
		await connection((e) => e.path === '/update-info' && e.tokenMatched);
		await permissions();
		ssh(
			"printf '%s\\n' 'Authorization: Bearer nuci-basicstation-public-fixture-token' '-----BEGIN PRIVATE KEY-----' 'nuci-synthetic-log-key-fragment' '-----END PRIVATE KEY-----' 'safe visible progress' >> /tmp/basicstation/log\n",
		);
		const log = await f.rpc.client.call<Log>('nuci.basicstation', 'log');
		expect(log.text).toContain('safe visible progress');
		expect(log.text).not.toContain('nuci-basicstation-public-fixture-token');
		expect(log.text).not.toContain('nuci-synthetic-log-key-fragment');
		expect(log.redacted).toBeGreaterThan(0);
		await tab(page, 'Log');
		await expect(page.getByTestId('bst-log')).toContainText('safe visible progress');
	} finally {
		await f.cleanup();
	}
});
appChecks({
	id: 'lorawan-basicstation',
	route,
	username: 'nucivbst',
	ready: 'bst-ready',
	readonlyControls: ['bst-start', 'bst-stop', 'bst-restart', 'bst-enable', 'bst-disable'],
	control: { object: 'nuci.basicstation', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.basicstation',
			method: 'certificate_set',
			args: { kind: 'trust', text: 'denied', revision: '' },
		},
	],
	config: { name: 'basicstation', section: 'auth', option: 'addr', value: 'denied.example' },
});
test('Basic Station: read-only auth and public-certificate controls', async ({ page }) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const username = 'nucivbstcfg',
		password = 'NuCI-basicstation-viewer-1';
	await rpc.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-lorawan-basicstation'],
		write: [],
	});
	try {
		await loginAs(page, username, password, route);
		await expect(page.getByTestId('bst-ready')).toBeVisible();
		await tab(page, 'Server');
		await edit(page, 'auth', 'auth');
		await expect(page.getByTestId('bst-field-addr')).toHaveAttribute('readonly', '');
		await expect(page.getByTestId('bst-field-mode')).toBeDisabled();
		await expect(page.getByTestId('bst-auth-done')).toHaveCount(0);
		await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
		await expect(page.getByTestId('bst-cert-trust')).toBeDisabled();
		await expect(page.getByTestId('bst-cert-crt')).toBeDisabled();
		await expect(page.getByTestId('bst-upload-trust')).toBeDisabled();
	} finally {
		await rpc.nuci.users.delete(username);
		await rpc.session.logout();
	}
});
