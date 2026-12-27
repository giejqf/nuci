// SPDX-License-Identifier: Apache-2.0
// nuci-app-acme (System → Certificates) against the real acme.sh on the lab:
// settings and DNS credentials round trip, a certificate issued by a local
// ACME server (e2e/lib/acme-stub.ts: the router's acme.sh talks to it over
// TLS, the challenge file is served by the router's uhttpd), the nightly
// schedule, and a run against Let's Encrypt's staging server that fails
// (when the lab has internet) with the reason shown.

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index.ts';
import { settled } from '../lib/a11y';
import { startAcmeStub } from '../lib/acme-stub';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { restoreConfig } from '../lib/uci';
import { saveAndApply, login, loginAs } from '../lib/ui';

const httpPort = process.env.NUCI_HTTP_PORT ?? '8080';
const base = `http://127.0.0.1:${httpPort}`;
const DOMAIN = 'router.nuci-e2e.example';
const TOKEN = 'tok$en-1;x';

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

async function exec(rpc: Rpc, bin: string, ...args: string[]) {
	const r = await rpc.file.exec(bin, args);
	return { code: r.code, out: r.stdout ?? '', err: r.stderr ?? '' };
}

const CA_FILE = '/etc/ssl/certs/nuci-acme-e2e.pem';

/** Put the router back: no daemon at boot, no certificates, no challenge link, no test CA. */
async function reset(rpc: Rpc, caHash?: string) {
	await exec(rpc, '/etc/init.d/acme', 'stop');
	await exec(rpc, '/etc/init.d/acme', 'disable');
	await exec(
		rpc,
		'/bin/rm',
		'-rf',
		'/etc/acme',
		'/etc/ssl/acme',
		'/var/run/acme/challenge/.well-known',
	);
	await exec(rpc, '/bin/mkdir', '-p', '/etc/acme', '/etc/ssl/acme');
	await exec(rpc, '/bin/rm', '-f', '/www/.well-known', CA_FILE);
	if (caHash) await exec(rpc, '/bin/rm', '-f', `/etc/ssl/certs/${caHash}.0`);
}

async function status(rpc: Rpc) {
	return rpc.client.call<{
		running: boolean;
		scheduled: boolean;
		certs: { section: string | null; issued: boolean; domains: string[] }[];
		log: { text: string }[];
	}>('nuci.acme', 'status');
}

/** Serious and critical WCAG 2.1 A/AA violations on what is on screen. */
async function seriousViolations(page: Page) {
	await settled(page);
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();
	return result.violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

const openTab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

const card = (page: Page, domain = DOMAIN) =>
	page.locator(`[data-testid="acme-cert"][data-domain="${domain}"]`);

test.describe.configure({ mode: 'serial' });

test('acme: settings, DNS credentials and validation round trip; the router never sends credentials back', async ({
	page,
}) => {
	test.setTimeout(slow(180_000));
	const rpc = await api();
	const before = await rpc.uci.getAll('acme');
	await reset(rpc);

	try {
		await login(page, 'system/acme');
		await expect(page.getByTestId('acme-running')).toHaveText('Idle');
		await expect(page.getByTestId('acme-scheduled')).toBeVisible();
		await openTab(page, 'Settings');

		await page.getByTestId('acme-email').fill('not an email');
		await expect(page.getByText('Enter an email address like name@example.com.')).toBeVisible();
		await page.getByTestId('acme-email').fill('admin@example.com');
		await page.getByTestId('acme-debug').check();

		// Remove what the package ships, then add one certificate.
		const certs = page.getByTestId('acme-certs');
		const remove = certs.getByRole('button', { name: /^Delete / });
		while ((await remove.count()) > 0) await remove.first().click();
		await page.getByTestId('acme-certs-add').click();

		// Wildcard names need DNS validation (webroot is the default).
		const domains = page.getByTestId('acme-cert-domains');
		const newDomain = domains.getByLabel('New entry for Domain names');
		await newDomain.fill('*.nuci-e2e.example');
		await expect(domains.getByRole('button', { name: 'Add entry' })).toBeDisabled();
		await newDomain.fill('NotLowerCase.example');
		await expect(domains.getByRole('button', { name: 'Add entry' })).toBeDisabled();
		await page.getByTestId('acme-cert-method').selectOption('dns');
		await newDomain.fill('*.nuci-e2e.example');
		await domains.getByRole('button', { name: 'Add entry' }).click();
		await expect(page.getByTestId('acme-cert-port')).toHaveCount(0);

		await page.getByTestId('acme-cert-dns').selectOption('dns_cf');
		// Cloudflare's API token is one of the alternative credential sets.
		await expect(page.getByTestId('acme-cred-CF_Key')).toBeVisible();
		const token = page.getByTestId('acme-cred-CF_Token');
		await expect(token).toHaveAttribute('type', 'password');
		await token.fill("a'b");
		await expect(
			page.getByText('Single quotes and control characters cannot be stored.'),
		).toBeVisible();
		await token.fill(TOKEN);
		await page.getByTestId('acme-cert-enabled').uncheck();
		await page.getByTestId('acme-certs-done').click();
		await expect(certs).toContainText('*.nuci-e2e.example');
		await expect(certs).toContainText('Off');
		await saveAndApply(page);

		const cfg = await rpc.uci.getAll('acme');
		const global = Object.values(cfg).find((s) => s['.type'] === 'acme');
		expect(global).toMatchObject({ account_email: 'admin@example.com', debug: '1' });
		const cert = Object.values(cfg).find((s) => s['.type'] === 'cert');
		expect(cert).toMatchObject({
			enabled: '0',
			validation_method: 'dns',
			dns: 'dns_cf',
			staging: '1',
			domains: ['*.nuci-e2e.example'],
			// single quotes: the init script evals this entry, nothing in it may expand
			credentials: [`CF_Token='${TOKEN}'`],
		});

		// What the page asks the router for never contains the credential.
		const st = JSON.stringify(await status(rpc));
		expect(st).not.toContain(TOKEN);
		expect(st).not.toContain('CF_Token');

		// Write-only on the page, too: it names the saved variable, not its value.
		await page.reload();
		await openTab(page, 'Settings');
		await page
			.getByRole('button', { name: /^Edit / })
			.first()
			.click();
		await expect(page.getByTestId('acme-cred-saved')).toContainText('CF_Token');
		await expect(token).toHaveValue('');
		await expect(token).toHaveAttribute('type', 'password');
		expect(await page.content()).not.toContain(TOKEN);

		// A new value replaces the saved one, clearing the field keeps it, cancelling too.
		const staged = page.getByTestId('apply-apply');
		await token.fill('other');
		await expect(staged).toHaveCount(1);
		await token.fill('');
		await expect(staged).toHaveCount(0);
		await page.getByTestId('acme-cred-clear').click();
		await expect(page.getByTestId('acme-cred-saved')).toHaveCount(0);
		await page.getByTestId('acme-certs-editor').getByRole('button', { name: 'Cancel' }).click();
		await expect(staged).toHaveCount(0);
	} finally {
		await restoreConfig(rpc, 'acme', before);
		await rpc.uci.apply(false);
		await reset(rpc);
	}
});

test('acme: a certificate is issued by a local ACME server, shown, left alone while valid; the schedule toggles', async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	const rpc = await api();
	const before = await rpc.uci.getAll('acme');
	await reset(rpc);
	let caHash: string | undefined;
	const caBundle = '/etc/ssl/certs/ca-certificates.crt';
	const caBackup = '/tmp/nuci-e2e-ca-bundle.bak';
	let backedUpBundle = false;
	const stub = await startAcmeStub({
		port: Number(httpPort) + 20000,
		publicHost: '10.0.2.2', // the host, seen from the QEMU guest
		routerHttpPort: Number(httpPort),
	});

	try {
		// The router trusts the stub's CA; the HTTP-01 check is served by uhttpd from the
		// challenge directory through a link in /www.
		// acme.sh uses wget (<hash>.0 in /etc/ssl/certs) or curl (mbedTLS ca-certificates.crt).
		await rpc.file.write(CA_FILE, stub.ca);
		caHash = (
			await exec(rpc, '/usr/bin/openssl', 'x509', '-hash', '-noout', '-in', CA_FILE)
		).out.trim();
		expect(caHash).toMatch(/^[0-9a-f]{8}$/);
		await exec(rpc, '/bin/ln', '-sf', 'nuci-acme-e2e.pem', `/etc/ssl/certs/${caHash}.0`);
		if ((await exec(rpc, '/bin/cp', caBundle, caBackup)).code === 0) {
			backedUpBundle = true;
			await rpc.file.write(caBundle, stub.ca);
		}
		await exec(rpc, '/bin/mkdir', '-p', '/var/run/acme/challenge/.well-known');
		await exec(
			rpc,
			'/bin/ln',
			'-sfn',
			'/var/run/acme/challenge/.well-known',
			'/www/.well-known',
		);

		await login(page, 'system/acme');
		await openTab(page, 'Settings');
		await page.getByTestId('acme-email').fill('admin@example.com');
		await page.getByTestId('acme-debug').uncheck();
		const certs = page.getByTestId('acme-certs');
		const remove = certs.getByRole('button', { name: /^Delete / });
		while ((await remove.count()) > 0) await remove.first().click();
		await page.getByTestId('acme-certs-add').click();
		const domains = page.getByTestId('acme-cert-domains');
		await domains.getByLabel('New entry for Domain names').fill(DOMAIN);
		await domains.getByRole('button', { name: 'Add entry' }).click();
		await page.getByTestId('acme-cert-staging').uncheck();
		await page.getByTestId('acme-cert-server').fill('http://insecure.example/dir');
		await page.getByTestId('acme-certs-done').click();
		await expect(page.getByText('Enter a name or an https:// address.')).toBeVisible();
		await page.getByTestId('acme-cert-server').fill(stub.url);
		await page.getByTestId('acme-certs-done').click();
		await saveAndApply(page);

		// Applying may already have started a renewal (the package's config trigger).
		const run = page.getByTestId('acme-run');
		await expect(run).toBeVisible();
		if (await run.isEnabled()) await run.click();
		await openTab(page, 'Certificates');
		await expect(card(page).getByTestId('acme-files')).toContainText(
			`/etc/ssl/acme/${DOMAIN}.fullchain.crt`,
			{ timeout: slow(180_000) },
		);
		await expect(card(page).getByTestId('acme-test-ca')).toBeVisible();
		await expect(card(page).getByTestId('acme-valid')).toContainText('days left');
		expect(stub.issued).toEqual([[DOMAIN]]);
		expect(stub.failures).toEqual([]);

		// Accessibility of the page with an issued certificate, and of the editor dialog.
		expect(await seriousViolations(page)).toEqual([]);
		await openTab(page, 'Settings');
		await page
			.getByRole('button', { name: /^Edit / })
			.first()
			.click();
		await expect(page.getByTestId('acme-cert-domains')).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);
		await page.getByTestId('acme-certs-editor').getByRole('button', { name: 'Cancel' }).click();
		await openTab(page, 'Certificates');

		// The files are what the page says they are.
		const x509 = await rpc.file.exec('/usr/bin/openssl', [
			'x509',
			'-in',
			`/etc/ssl/acme/${DOMAIN}.crt`,
			'-noout',
			'-subject',
			'-issuer',
			'-ext',
			'subjectAltName',
		]);
		expect(x509.stdout).toContain(DOMAIN);
		expect(x509.stdout).toContain('STAGING');
		const key = await rpc.file.exec('/usr/bin/openssl', [
			'pkey',
			'-in',
			`/etc/ssl/acme/${DOMAIN}.key`,
			'-noout',
		]);
		expect(key.code).toBe(0);

		// Neither the private key nor a certificate body is in what the router reports.
		const st = JSON.stringify(await status(rpc));
		expect(st).not.toContain('PRIVATE KEY');
		expect(st).not.toContain('BEGIN CERTIFICATE');
		expect((await status(rpc)).log.some((l) => /Cert success/.test(l.text))).toBe(true);

		// The certificate is only hinted at for the web server, never wired in.
		await expect(page.getByTestId('acme-use')).toContainText('uci set uhttpd.main.cert=');
		const uhttpd = await rpc.uci.getAll('uhttpd');
		expect(uhttpd.main?.cert).not.toContain('acme');

		// A second run leaves a valid certificate alone.
		await expect(run).toBeEnabled({ timeout: slow(60_000) });
		await run.click();
		await expect
			.poll(
				async () =>
					(await status(rpc)).log.some((l) => /Skipping|Next renewal/.test(l.text)),
				{
					timeout: slow(120_000),
				},
			)
			.toBe(true);
		expect(stub.issued).toHaveLength(1);

		// Nightly renewal: the package's cron entry (off here: the spec disabled the service).
		const cron = async () => (await exec(rpc, '/bin/cat', '/etc/crontabs/root')).out;
		const badge = page.getByTestId('acme-scheduled');
		await expect(badge).toHaveText('Nightly renewal off');
		await page.getByTestId('acme-schedule').click();
		await expect(badge).toHaveText('Nightly renewal on', { timeout: slow(60_000) });
		expect(await cron()).toContain('/etc/init.d/acme renew');
		await expect(page.getByTestId('acme-schedule')).toContainText('Turn nightly renewal off');
		await page.getByTestId('acme-schedule').click();
		await expect(badge).toHaveText('Nightly renewal off', { timeout: slow(60_000) });
		expect(await cron()).not.toContain('/etc/init.d/acme renew');
	} finally {
		if (backedUpBundle) {
			await exec(rpc, '/bin/cp', caBackup, caBundle).catch(() => {});
			await exec(rpc, '/bin/rm', '-f', caBackup).catch(() => {});
		}
		await restoreConfig(rpc, 'acme', before);
		await rpc.uci.apply(false);
		await reset(rpc, caHash);
		await stub.close();
	}
});

test("acme: a run against Let's Encrypt's staging server that fails shows the reason", async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	const rpc = await api();
	// Needs the internet from the router (the lab's second NIC has it through QEMU's NAT).
	const reach = await rpc.file.exec('/bin/uclient-fetch', [
		'-q',
		'-T',
		'10',
		'-O',
		'/dev/null',
		'https://acme-staging-v02.api.letsencrypt.org/directory',
	]);
	test.skip(reach.code !== 0, "the router cannot reach Let's Encrypt's staging server");

	const before = await rpc.uci.getAll('acme');
	await reset(rpc);

	try {
		await login(page, 'system/acme');
		// .example is not a public suffix: the CA refuses the account's contact address.
		await openTab(page, 'Settings');
		await page.getByTestId('acme-email').fill('admin@nuci-e2e.example');
		await page.getByTestId('acme-debug').uncheck();
		const certs = page.getByTestId('acme-certs');
		const remove = certs.getByRole('button', { name: /^Delete / });
		while ((await remove.count()) > 0) await remove.first().click();
		await page.getByTestId('acme-certs-add').click();
		const domains = page.getByTestId('acme-cert-domains');
		await domains.getByLabel('New entry for Domain names').fill(DOMAIN);
		await domains.getByRole('button', { name: 'Add entry' }).click();
		await page.getByTestId('acme-certs-done').click();
		await saveAndApply(page);

		const run = page.getByTestId('acme-run');
		await expect(run).toBeVisible();
		if (await run.isEnabled()) await run.click();
		await openTab(page, 'Certificates');
		await expect(card(page).getByTestId('acme-failed')).toBeVisible({ timeout: slow(180_000) });
		await expect(card(page)).toContainText('Failed');
		await openTab(page, 'Log');
		await expect(page.getByTestId('acme-log')).toContainText('invalidContact');
		await expect(page.getByTestId('acme-log')).toContainText('acme-staging');
		const st = await status(rpc);
		expect(st.certs.find((c) => c.domains[0] === DOMAIN)?.issued).toBe(false);
		await expect(page.getByTestId('acme-running')).toHaveText('Idle', {
			timeout: slow(60_000),
		});
	} finally {
		await restoreConfig(rpc, 'acme', before);
		await rpc.uci.apply(false);
		await reset(rpc);
	}
});

test('acme: a read-only user sees the certificates, never the configuration with its credentials', async ({
	page,
}) => {
	const rpc = await api();
	const before = await rpc.uci.getAll('acme');
	const section = 'nuci_e2e_secret';
	const username = 'nuciacmenosecret';
	const password = 'NuCI-app-viewer-test-1';
	await rpc.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-acme'],
		write: [],
	});
	const viewer = createRpc({ endpoint: `${base}/ubus`, storage: null });

	try {
		await rpc.uci.add(
			'acme',
			'cert',
			{
				enabled: '0',
				domains: ['secret.nuci-e2e.example'],
				validation_method: 'dns',
				dns: 'dns_cf',
				credentials: [`CF_Token='${TOKEN}'`],
			},
			section,
		);
		await rpc.uci.apply(false);

		await viewer.session.login(username, password);
		const refused = await viewer.uci.getAll('acme').catch((e: unknown) => e);
		expect(isRpcError(refused) && refused.isPermissionDenied).toBe(true);
		const st = JSON.stringify(await status(viewer));
		expect(st).toContain(section);
		expect(st).not.toContain(TOKEN);

		await loginAs(page, username, password, 'system/acme');
		await expect(page.getByTestId('acme-readonly')).toBeVisible();
		await expect(page.getByTestId('acme-cert').first()).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Settings', exact: true })).toHaveCount(0);
		await expect(page.getByTestId('acme-run')).toHaveCount(0);
	} finally {
		await viewer.session.logout().catch(() => {});
		await rpc.nuci.users.delete(username);
		await restoreConfig(rpc, 'acme', before);
		await rpc.uci.apply(false);
	}
});

appChecks({
	id: 'acme',
	route: 'system/acme',
	username: 'nuciacmeview',
	ready: 'acme-running',
	control: { object: 'nuci.acme', method: 'renew', args: {} },
	extraDenied: [
		{ object: 'nuci.acme', method: 'abort', args: {} },
		{ object: 'nuci.acme', method: 'schedule', args: { enable: true } },
	],
	config: { name: 'acme', section: '@acme[0]', option: 'debug', value: '1' },
});
