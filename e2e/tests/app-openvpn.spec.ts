// SPDX-License-Identifier: Apache-2.0
// nuci-app-openvpn on the lab router (real openvpn): a server and a client
// instance made in the UI connect to each other over the loopback address
// with a throwaway PKI; the file editor keeps inline keys hidden. Needs no
// internet. The backend package is installed on the lab (see INTEGRATION.md).

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { settled } from '../lib/a11y';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { restoreConfig } from '../lib/uci';
import { saveAndApply, login } from '../lib/ui';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

interface Inst {
	name: string;
	state: string;
	device: string | null;
	address: string | null;
	error: string | null;
	clients: { name: string }[];
}
interface VpnFile {
	name: string;
	size: number;
	kind: string;
	secrets?: boolean;
}

const status = (rpc: Rpc) =>
	rpc.client.call<{ running: boolean; instances: Inst[] }>('nuci.openvpn', 'status', {});
const files = async (rpc: Rpc) =>
	(await rpc.client.call<{ files: VpnFile[] }>('nuci.openvpn', 'files', {})).files;
const write = (rpc: Rpc, name: string, content: string) =>
	rpc.client.call('nuci.openvpn', 'file_write', { name, content });

async function addListEntry(page: Page, testid: string, label: string, value: string) {
	const list = page.getByTestId(testid);
	await list.getByLabel(`New entry for ${label}`).fill(value);
	await list.getByRole('button', { name: 'Add entry' }).click();
}

/** A CA and a server and a client certificate (EC keys), as PEM strings. */
function makePki() {
	const dir = mkdtempSync(join(tmpdir(), 'nuci-e2e-ovpn-'));
	const run = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
	try {
		run(
			'req',
			'-x509',
			'-newkey',
			'ec',
			'-pkeyopt',
			'ec_paramgen_curve:prime256v1',
			'-nodes',
			'-keyout',
			'ca.key',
			'-out',
			'ca.crt',
			'-subj',
			'/CN=nuci-e2e-ca',
			'-days',
			'2',
		);
		for (const [name, eku] of [
			['server', 'serverAuth'],
			['client', 'clientAuth'],
		] as const) {
			run(
				'req',
				'-newkey',
				'ec',
				'-pkeyopt',
				'ec_paramgen_curve:prime256v1',
				'-nodes',
				'-keyout',
				`${name}.key`,
				'-out',
				`${name}.csr`,
				'-subj',
				`/CN=${name}`,
			);
			writeFileSync(
				join(dir, `${name}.ext`),
				`basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=${eku}\n`,
			);
			run(
				'x509',
				'-req',
				'-in',
				`${name}.csr`,
				'-CA',
				'ca.crt',
				'-CAkey',
				'ca.key',
				'-CAcreateserial',
				'-out',
				`${name}.crt`,
				'-days',
				'2',
				'-extfile',
				`${name}.ext`,
			);
		}
		const read = (f: string) => readFileSync(join(dir, f), 'utf8');
		return {
			ca: read('ca.crt'),
			serverCert: read('server.crt'),
			serverKey: read('server.key'),
			clientCert: read('client.crt'),
			clientKey: read('client.key'),
		};
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const MINE = /^e2e-/;

test.describe.configure({ mode: 'serial' });

async function cleanup(rpc: Rpc, before?: Awaited<ReturnType<Rpc['uci']['getAll']>>) {
	await rpc.client.call('nuci.openvpn', 'service', { action: 'stop' }).catch(() => {});
	if (before) {
		await restoreConfig(rpc, 'openvpn', before);
		await rpc.uci.apply(false);
	}
	for (const f of await files(rpc).catch(() => [] as VpnFile[]))
		if (MINE.test(f.name))
			await rpc.client.call('nuci.openvpn', 'file_delete', { name: f.name }).catch(() => {});
}

test('openvpn: a server and a client made in the UI connect to each other', async ({ page }) => {
	test.setTimeout(slow(420_000));
	const rpc = await api();
	const before = await rpc.uci.getAll('openvpn');
	await cleanup(rpc);
	const pki = makePki();

	try {
		// Certificates and keys go in through the file editor's method; reading them back is refused.
		await write(rpc, 'e2e-ca.crt', pki.ca);
		await write(rpc, 'e2e-server.crt', pki.serverCert);
		await write(rpc, 'e2e-server.key', pki.serverKey);
		await write(rpc, 'e2e-client.crt', pki.clientCert);
		await write(rpc, 'e2e-client.key', pki.clientKey);
		await expect(
			rpc.client.call('nuci.openvpn', 'file_read', { name: 'e2e-server.key' }),
		).rejects.toThrow();

		await login(page, 'network/openvpn');
		await expect(page.getByRole('heading', { name: 'OpenVPN', level: 1 })).toBeVisible();
		await expect(page.getByTestId('openvpn-running')).toHaveText('Stopped');

		// --- the server
		const editor = page.getByTestId('openvpn-instances-editor');
		const done = page.getByTestId('openvpn-instances-done');
		await page.getByTestId('openvpn-instances-add').click();
		await page.getByTestId('openvpn-instances-name').fill('bad name');
		await done.click();
		await expect(page.getByText('Use 1 to 32 letters, digits or underscores.')).toBeVisible();
		await page.getByTestId('openvpn-instances-name').fill('e2e_srv');
		await page.getByTestId('openvpn-role').selectOption('server');
		await page.getByTestId('openvpn-enabled').check();
		await page.getByTestId('openvpn-dev').fill('tun1');
		await editor.getByRole('tab', { name: 'Network' }).click();
		await page.getByTestId('openvpn-port').fill('99999');
		await done.click();
		await expect(page.getByText('Enter a port between 1 and 65535.')).toBeVisible();
		await expect(editor).toBeVisible();
		await page.getByTestId('openvpn-port').fill('11941');
		await page.getByTestId('openvpn-local').fill('127.0.0.1');
		await page.getByTestId('openvpn-server').fill('10.99.0.0 255.255.255.0');
		await editor.getByRole('tab', { name: 'Encryption' }).click();
		await page.getByTestId('openvpn-ca').fill('/etc/openvpn/e2e-ca.crt');
		await page.getByTestId('openvpn-cert').fill('/etc/openvpn/e2e-server.crt');
		await page.getByTestId('openvpn-key').fill('/etc/openvpn/e2e-server.key');
		await editor.getByRole('tab', { name: 'Routes' }).click();
		await addListEntry(
			page,
			'openvpn-push',
			'Options sent to clients',
			'route 10.77.0.0 255.255.255.0',
		);
		await done.click();

		// --- the client
		await page.getByTestId('openvpn-instances-add').click();
		await page.getByTestId('openvpn-instances-name').fill('e2e_cli');
		await page.getByTestId('openvpn-enabled').check();
		await page.getByTestId('openvpn-dev').fill('tun2');
		await editor.getByRole('tab', { name: 'Network' }).click();
		await page
			.getByTestId('openvpn-remote')
			.getByLabel('New entry for Servers')
			.fill('bad host name');
		await expect(page.getByText(/Enter a host, optionally a port/)).toBeVisible();
		await addListEntry(page, 'openvpn-remote', 'Servers', '127.0.0.1 11941');
		await editor.getByRole('tab', { name: 'Encryption' }).click();
		await page.getByTestId('openvpn-ca').fill('/etc/openvpn/e2e-ca.crt');
		await page.getByTestId('openvpn-cert').fill('/etc/openvpn/e2e-client.crt');
		await page.getByTestId('openvpn-key').fill('/etc/openvpn/e2e-client.key');
		await done.click();

		// Staged only until applied; the files are found, so no warning about them.
		expect(await rpc.uci.getAll('openvpn')).not.toHaveProperty('e2e_srv');
		await saveAndApply(page);
		const uci = await rpc.uci.getAll('openvpn');
		expect(uci.e2e_srv).toMatchObject({
			'.type': 'openvpn',
			enabled: '1',
			dev: 'tun1',
			port: '11941',
			local: '127.0.0.1',
			server: '10.99.0.0 255.255.255.0',
			ca: '/etc/openvpn/e2e-ca.crt',
			push: ['route 10.77.0.0 255.255.255.0'],
		});
		expect(uci.e2e_cli).toMatchObject({
			client: '1',
			dev: 'tun2',
			remote: ['127.0.0.1 11941'],
		});
		await expect(page.getByTestId('openvpn-missing-e2e_srv')).toHaveCount(0);

		// --- start the service: both instances come up and find each other
		await expect(page.getByTestId('openvpn-not-started')).toBeVisible({
			timeout: slow(30_000),
		});
		await page.getByTestId('openvpn-start').click();
		await expect(page.getByTestId('openvpn-running')).toHaveText('Running', {
			timeout: slow(60_000),
		});
		await expect(page.getByTestId('openvpn-state-e2e_srv')).toHaveText('Listening', {
			timeout: slow(60_000),
		});
		await expect(page.getByTestId('openvpn-state-e2e_cli')).toHaveText('Connected', {
			timeout: slow(90_000),
		});
		await expect(page.getByTestId('openvpn-tunnel-e2e_srv')).toContainText('tun1 10.99.0.1/24');
		await expect(page.getByTestId('openvpn-tunnel-e2e_cli')).toContainText('tun2 10.99.0.2/24');

		// The server's route reached the client, and the server lists the client
		// (its status file is refreshed every 60 s).
		await page.getByTestId('openvpn-log-e2e_cli').click();
		await expect(page.getByTestId('openvpn-log-text')).toContainText(
			'route 10.77.0.0 255.255.255.0',
			{ timeout: slow(30_000) },
		);
		await page.getByTestId('openvpn-log-modal').getByRole('button', { name: 'Close' }).click();
		const clients = page.getByTestId('openvpn-clients-table');
		await expect(clients).toContainText('client', { timeout: slow(120_000) });
		await expect(clients).toContainText('10.99.0.2');
		await expect(clients).not.toContainText('udp4:');
		const st = await status(rpc);
		const cli = st.instances.find((i) => i.name === 'e2e_cli')!;
		expect(cli.error).toBeNull();
		expect(st.instances.find((i) => i.name === 'e2e_srv')!.clients.map((c) => c.name)).toEqual([
			'client',
		]);

		// --- stop and start one instance
		await page.getByTestId('openvpn-stop-e2e_cli').click();
		await expect(page.getByTestId('openvpn-state-e2e_cli')).toHaveText('Stopped', {
			timeout: slow(60_000),
		});
		await expect(page.getByTestId('openvpn-state-e2e_srv')).toHaveText('Listening');
		await page.getByTestId('openvpn-start-e2e_cli').click();
		await expect(page.getByTestId('openvpn-state-e2e_cli')).toHaveText('Connected', {
			timeout: slow(90_000),
		});

		// --- a change applies to the running service: the client now names a CA file that is not there
		await page.getByRole('button', { name: 'Edit e2e_cli' }).click();
		await editor.getByRole('tab', { name: 'Encryption' }).click();
		await page.getByTestId('openvpn-ca').fill('/etc/openvpn/e2e-nothing.crt');
		await done.click();
		await saveAndApply(page);
		await expect(page.getByTestId('openvpn-state-e2e_cli')).toHaveText('Stopped', {
			timeout: slow(90_000),
		});
		await expect(page.getByTestId('openvpn-error-e2e_cli')).toContainText(/e2e-nothing\.crt/, {
			timeout: slow(60_000),
		});
		await expect(page.getByTestId('openvpn-missing-e2e_cli')).toContainText('CA certificate');
	} finally {
		await cleanup(rpc, before);
	}
});

test('openvpn: configuration files keep inline keys hidden, credential files are write-only', async ({
	page,
}) => {
	test.setTimeout(slow(180_000));
	const rpc = await api();
	await cleanup(rpc);
	const KEY = 'MIGHfakeprivatekeymaterial';
	const ovpn = `client\ndev tun\nremote vpn.example.net 1194\n<ca>\n-----BEGIN CERTIFICATE-----\nMIIBpublic\n-----END CERTIFICATE-----\n</ca>\n<key>\n-----BEGIN PRIVATE KEY-----\n${KEY}\n-----END PRIVATE KEY-----\n</key>\n`;

	try {
		await login(page, 'network/openvpn');
		const table = page.getByTestId('openvpn-files-table');

		// New file from pasted content
		await page.getByTestId('openvpn-file-new').click();
		await page.getByTestId('openvpn-file-name').fill('../evil.ovpn');
		await page.getByTestId('openvpn-file-save').click();
		await expect(page.getByText(/^Use letters, digits and - _ \./)).toBeVisible();
		await page.getByTestId('openvpn-file-name').fill('e2e-provider.ovpn');
		await page.getByTestId('openvpn-file-content').fill(ovpn);
		await page.getByTestId('openvpn-file-save').click();
		await expect(page.getByText('e2e-provider.ovpn saved.')).toBeVisible();
		const row = table.locator('tr', { hasText: 'e2e-provider.ovpn' });
		await expect(row).toContainText('Contains keys');

		// Shown without the key; an edit keeps it
		await page.getByTestId('openvpn-file-edit-e2e-provider.ovpn').click();
		const text = page.getByTestId('openvpn-file-content');
		await expect(text).toHaveValue(/remote vpn\.example\.net 1194/);
		await expect(page.getByTestId('openvpn-file-hidden')).toBeVisible();
		const shown = await text.inputValue();
		expect(shown).not.toContain(KEY);
		expect(shown).toContain('MIIBpublic');
		const before = (await files(rpc)).find((f) => f.name === 'e2e-provider.ovpn')!;
		await text.fill(shown + 'verb 4\n');
		await page.getByTestId('openvpn-file-save').click();
		await expect(page.getByText('e2e-provider.ovpn saved.').last()).toBeVisible();
		const after = (await files(rpc)).find((f) => f.name === 'e2e-provider.ovpn')!;
		expect(after.size).toBe(before.size + 'verb 4\n'.length);
		const again = await rpc.client.call<{ content: string }>('nuci.openvpn', 'file_read', {
			name: 'e2e-provider.ovpn',
		});
		expect(again.content).toContain('verb 4');
		expect(again.content).not.toContain(KEY);

		// A credential file: written, never shown
		await write(
			rpc,
			'e2e-client.key',
			`-----BEGIN PRIVATE KEY-----\n${KEY}\n-----END PRIVATE KEY-----\n`,
		);
		await page.reload();
		await page.getByTestId('openvpn-file-edit-e2e-client.key').click();
		await expect(page.getByTestId('openvpn-file-content')).toHaveValue('');
		await expect(page.getByText('The current content is not shown.')).toBeVisible();
		await page.getByRole('button', { name: 'Cancel' }).click();

		// A generated static key
		await page.getByTestId('openvpn-genkey').click();
		await page.getByTestId('openvpn-genkey-name').fill('e2e-ta.key');
		await page.getByTestId('openvpn-genkey-create').click();
		await expect(page.getByText('e2e-ta.key generated.')).toBeVisible();
		await expect(table.locator('tr', { hasText: 'e2e-ta.key' })).toBeVisible();

		// Delete
		await page.getByTestId('openvpn-file-delete-e2e-ta.key').click();
		await page.getByTestId('openvpn-file-delete-confirm').click();
		await expect(page.getByText('e2e-ta.key deleted.')).toBeVisible();
		await expect(table.locator('tr', { hasText: 'e2e-ta.key' })).toHaveCount(0);

		// The router refuses names outside /etc/openvpn, whatever the browser sends.
		for (const name of [
			'../etc/passwd',
			'/etc/passwd',
			'a/b.conf',
			'x.sh',
			'.hidden.conf',
			'a.conf\n/x',
			'x\na.conf',
		])
			await expect(write(rpc, name, 'x\n'), name).rejects.toThrow();
	} finally {
		await cleanup(rpc);
	}
});

test('openvpn: the instance editor and the file editor have no serious accessibility violations', async ({
	page,
}) => {
	test.setTimeout(slow(180_000));
	await login(page, 'network/openvpn');
	const serious = async (where: string) => {
		await settled(page);
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		return result.violations
			.filter((v) => v.impact === 'serious' || v.impact === 'critical')
			.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
	};
	const problems: string[] = [];
	// The package's sample client has every tab of a client.
	await page.getByRole('button', { name: 'Edit sample_client' }).click();
	const editor = page.getByTestId('openvpn-instances-editor');
	const close = editor.getByRole('button', { name: 'Cancel' });
	await expect(editor).toBeVisible();
	for (const tab of ['General', 'Network', 'Encryption', 'Routes', 'Login', 'Advanced']) {
		await editor.getByRole('tab', { name: tab }).click();
		problems.push(...(await serious(`client ${tab}`)));
	}
	await close.click();
	await page.getByRole('button', { name: 'Edit sample_server' }).click();
	for (const tab of ['Network', 'Routes']) {
		await editor.getByRole('tab', { name: tab }).click();
		problems.push(...(await serious(`server ${tab}`)));
	}
	await close.click();
	await page.getByTestId('openvpn-file-new').click();
	problems.push(...(await serious('new file')));
	await page.getByRole('button', { name: 'Cancel' }).click();
	await page.getByTestId('openvpn-log-sample_client').click();
	await expect(page.getByTestId('openvpn-log-modal')).toBeVisible();
	problems.push(...(await serious('log')));
	expect(problems, problems.join('\n')).toEqual([]);
});

appChecks({
	id: 'openvpn',
	route: 'network/openvpn',
	username: 'e2eopenvpnview',
	ready: 'openvpn-running',
	control: { object: 'nuci.openvpn', method: 'service', args: { action: 'start' } },
	extraDenied: [
		{
			object: 'nuci.openvpn',
			method: 'file_write',
			args: { name: 'e2e-denied.conf', content: 'client' },
		},
		{ object: 'nuci.openvpn', method: 'file_delete', args: { name: 'e2e-denied.conf' } },
		{
			object: 'nuci.openvpn',
			method: 'genkey',
			args: { name: 'e2e-denied.key', kind: 'secret' },
		},
	],
	config: { name: 'openvpn', section: 'sample_client', option: 'enabled', value: '1' },
});
