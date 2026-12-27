// SPDX-License-Identifier: Apache-2.0
// nuci-app-statistics against the real backend on the lab router: collectd with
// the rrdtool plugin is configured through the page (uci "collectd", applied with
// the rollback protocol), collects with a short interval, and the graphs show the
// stored data. No internet needed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { settled } from '../lib/a11y';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { saveAndApply, login } from '../lib/ui';
import { restoreConfig } from '../lib/uci';

const REPO = join(import.meta.dirname, '../..');
const catalog = (p: string) =>
	JSON.parse(readFileSync(join(REPO, p), 'utf8')) as Record<string, string>;
const KEYS = new Set(Object.keys(catalog('apps/nuci-app-statistics/src/en.json')));

/** Visible texts and accessible names that are raw catalog keys (= missing translations). */
async function rawKeys(page: Page): Promise<string[]> {
	const found = await page.evaluate(() => {
		const out: string[] = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const s = n.textContent?.trim();
			if (s) out.push(s);
		}
		for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]'))
			for (const a of ['aria-label', 'title', 'placeholder']) {
				const v = el.getAttribute(a);
				if (v) out.push(v.trim());
			}
		return out;
	});
	return [...new Set(found.filter((s) => KEYS.has(s)))];
}

async function serious(page: Page): Promise<string[]> {
	await settled(page);
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();
	return result.violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`);
}

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

interface Series {
	times: number[];
	step: number;
	series: { ds: string; type_instance: string; values: (number | null)[] }[];
}
const series = (rpc: Rpc, args: Record<string, unknown>) =>
	rpc.client.call<Series>('nuci.statistics', 'series', args);

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
/** Choose the kind of data the graphs show. */
const show = (page: Page, label: string) => page.getByTestId('stat-group').selectOption({ label });

test.describe.configure({ mode: 'serial' });

test('statistics: configure collectd in the page, collect, and see real data points', async ({
	page,
}) => {
	test.setTimeout(slow(420_000));
	const rpc = await api();
	const before = await rpc.uci.getAll('collectd');
	// A pristine start: nothing running, nothing stored.
	await rpc.file.exec('/etc/init.d/collectd', ['stop']);
	await rpc.file.exec('/bin/rm', ['-rf', '/tmp/rrd']);

	try {
		await login(page, 'status/statistics');
		await expect(page.getByRole('heading', { level: 1, name: 'Statistics' })).toBeVisible();
		await expect(page.getByTestId('stat-running')).toHaveText('Stopped');
		await expect(page.getByTestId('stat-nodata')).toBeVisible();

		// --- collection and storage ---
		await tab(page, 'Collection');
		const interval = page.getByTestId('stat-interval');
		await interval.fill('0');
		await expect(page.getByText('The value is out of range.')).toBeVisible();
		await interval.fill('5');
		await page.getByTestId('stat-plugin-rrdtool-enable').check();
		const dir = page.getByTestId('stat-datadir');
		await expect(dir).toHaveValue('/tmp/rrd');
		await dir.fill('/tmp/rrd"');
		await expect(
			page.getByText('Enter an absolute path of letters, digits and . _ / - only.'),
		).toBeVisible();
		await dir.fill('/tmp/rrd');

		// --- plugins ---
		await tab(page, 'Plugins');
		for (const p of ['cpu', 'memory', 'load', 'interface', 'df', 'ping'])
			await page.getByTestId(`stat-plugin-${p}-enable`).check();
		const ifaces = page.getByTestId('stat-interface-list');
		await ifaces.locator('input').last().fill('br-lan');
		await ifaces.locator('input').last().press('Enter');
		const hosts = page.getByTestId('stat-ping-hosts');
		await hosts.locator('input').last().fill('not a host');
		await expect(page.getByText('Enter a host name or an IP address.')).toBeVisible();
		await hosts.locator('input').last().fill('127.0.0.1');
		await hosts.locator('input').last().press('Enter');
		await expect(page.getByTestId('stat-mountpoint-list').locator('input').first()).toHaveValue(
			'/overlay',
		);
		await saveAndApply(page);

		// What the router got: uci, and the config collectd's init script generated from it.
		const uci = await rpc.uci.getAll('collectd');
		expect(uci.globals?.Interval).toBe('5');
		expect(uci.rrdtool).toMatchObject({ enable: '1', DataDir: '/tmp/rrd' });
		expect(uci.ping?.Host).toEqual(['127.0.0.1']);
		expect(uci.interface?.Interface).toEqual(['br-lan']);

		// Nothing started collectd (it was stopped and an apply only restarts what runs):
		// start it from the page.
		const running = page.getByTestId('stat-running');
		await expect(running).toHaveText('Stopped');
		await expect(page.getByTestId('stat-start')).toBeEnabled();
		await page.getByTestId('stat-start').click();
		await expect(running).toHaveText('Running', { timeout: slow(60_000) });
		const conf = await rpc.file.read('/tmp/collectd.conf');
		expect(conf).toContain('Interval 5\n');
		for (const p of ['cpu', 'memory', 'load', 'interface', 'df', 'rrdtool', 'ping'])
			expect(conf).toContain(`LoadPlugin ${p}\n`);
		expect(conf).toContain('<Plugin rrdtool>\n\tDataDir "/tmp/rrd"\n</Plugin>');
		expect(conf).toContain('<Plugin ping>\n\tHost "127.0.0.1"\n</Plugin>');

		// --- the graphs ---
		await tab(page, 'Graphs');
		await expect(page.getByTestId('stat-group')).toBeVisible({ timeout: slow(120_000) });
		await page.getByTestId('stat-range').selectOption('600');
		await show(page, 'CPU');
		const cpu = page.getByTestId('stat-chart-cpu-0');
		await expect(cpu).toBeVisible({ timeout: slow(120_000) });
		// a drawn line (at least two points) and a real value, not the "—" of no data
		await expect(cpu.locator('svg path[stroke="var(--viz-1)"]')).toHaveAttribute(
			'd',
			/^M[^L]*L/,
			{ timeout: slow(120_000) },
		);
		await expect(page.getByTestId('stat-chart-cpu-0-value-user')).toHaveText(/^\d/);
		await expect(
			page.getByTestId('stat-charts').getByRole('heading', { name: 'CPU 0' }),
		).toBeVisible();

		await show(page, 'Memory');
		await expect(page.getByTestId('stat-chart-memory-value-free')).toHaveText(
			/[1-9]\d* ?(KiB|MiB|GiB)/,
			{
				timeout: slow(60_000),
			},
		);
		await show(page, 'Load');
		await expect(page.getByTestId('stat-chart-load-value-shortterm')).toHaveText(/^\d/, {
			timeout: slow(60_000),
		});

		await show(page, 'Traffic');
		await expect(page.getByTestId('stat-iface')).toHaveValue('br-lan');
		const traffic = page.getByTestId('stat-chart-traffic-br-lan');
		await expect(traffic.locator('svg path[stroke="var(--viz-1)"]')).toHaveAttribute(
			'd',
			/^M[^L]*L/,
			{ timeout: slow(120_000) },
		);
		await expect(page.getByTestId('stat-chart-traffic-br-lan-value-rx')).toHaveText(/bit\/s$/);
		// the browser's own requests crossed br-lan, so the counters moved
		const octets = await series(rpc, {
			plugin: 'interface',
			instance: 'br-lan',
			type: 'if_octets',
			since: 600,
			points: 240,
		});
		expect(octets.series.map((s) => s.ds).sort()).toEqual(['rx', 'tx']);
		expect(octets.step).toBeGreaterThanOrEqual(5);
		const moved = octets.series.flatMap((s) => s.values).filter((v) => v !== null && v > 0);
		expect(moved.length).toBeGreaterThan(0);

		await show(page, 'Latency');
		const ping = page.getByTestId('stat-chart-ping');
		await expect(ping.locator('svg path[stroke="var(--viz-1)"]')).toHaveAttribute(
			'd',
			/^M[^L]*L/,
			{
				timeout: slow(120_000),
			},
		);
		await show(page, 'Disk space');
		await expect(page.getByTestId('stat-mount')).toHaveValue('overlay');
		await expect(page.getByTestId('stat-chart-df-overlay-value-used')).toHaveText(
			/[1-9]\d* ?(KiB|MiB|GiB)/,
			{ timeout: slow(60_000) },
		);

		// The storage card counts what is stored.
		await tab(page, 'Collection');
		await expect(page.getByTestId('stat-datadir-now')).toHaveText('/tmp/rrd');
		await expect(page.getByTestId('stat-stored')).toHaveText(/^[1-9]\d* files, /);

		await tab(page, 'Log');
		await expect(page.getByTestId('stat-log')).toContainText('entering read-loop');

		// --- accessibility with graphs on screen (both schemes), and the languages ---
		await tab(page, 'Graphs');
		await show(page, 'CPU');
		await expect(page.getByTestId('stat-chart-cpu-0')).toBeVisible();
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			expect(await serious(page), scheme).toEqual([]);
		}
		for (const [locale, title, tabs] of [
			['de', 'Statistik', ['Diagramme', 'Erfassung', 'Plugins', 'Protokoll']],
			['zh-CN', '统计', ['图表', '采集', '插件', '日志']],
		] as const) {
			await page.evaluate((l) => localStorage.setItem('nuci.locale', l), locale);
			await page.reload();
			await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
			await expect(page.getByTestId('stat-chart-cpu-0')).toBeVisible({
				timeout: slow(60_000),
			});
			for (const name of tabs) {
				await tab(page, name);
				expect(await rawKeys(page), `${locale} ${name}`).toEqual([]);
				expect(await serious(page), `${locale} ${name}`).toEqual([]);
			}
		}
		await page.evaluate(() => localStorage.removeItem('nuci.locale'));
		await page.reload();
		await expect(page.getByRole('heading', { level: 1, name: 'Statistics' })).toBeVisible();

		// --- turning a plugin off removes it from the generated config ---
		await tab(page, 'Plugins');
		await page.getByTestId('stat-plugin-ping-enable').uncheck();
		await saveAndApply(page);
		await expect
			.poll(async () => rpc.file.read('/tmp/collectd.conf'), { timeout: slow(60_000) })
			.not.toContain('LoadPlugin ping');
		expect((await rpc.uci.getAll('collectd')).ping?.enable).toBe('0');

		// --- the server side refuses what the page would not send ---
		for (const bad of [
			{ plugin: '../etc', instance: '' },
			{ plugin: 'cpu', instance: '../..' },
			{ plugin: 'cpu', instance: '0', since: 1 },
			{ plugin: 'cpu', instance: '0', type: '../x' },
			{ plugin: 'cpu\nx', instance: '0' },
			{ plugin: 'cpu', instance: '0\n../..' },
			{ plugin: 'cpu', instance: '0', type: 'cpu\nx' },
		])
			await expect(rpc.client.call('nuci.statistics', 'series', bad)).rejects.toThrow();
		await expect(
			rpc.client.call('nuci.statistics', 'series', { plugin: 'cpu', instance: '42' }),
		).rejects.toThrow();
		await expect(
			rpc.client.call('nuci.statistics', 'service', { action: 'reboot' }),
		).rejects.toThrow();
		await expect(
			rpc.client.call('nuci.statistics', 'service', { action: 'start\nstop' }),
		).rejects.toThrow();

		// Stop from the page.
		await page.getByTestId('stat-stop').click();
		await expect(page.getByTestId('stat-running')).toHaveText('Stopped', {
			timeout: slow(60_000),
		});
	} finally {
		await rpc.file.exec('/etc/init.d/collectd', ['stop']).catch(() => {});
		await rpc.file.exec('/etc/init.d/collectd', ['disable']).catch(() => {});
		await restoreConfig(rpc, 'collectd', before);
		await rpc.uci.apply(false);
		await rpc.file.exec('/bin/rm', ['-rf', '/tmp/rrd']);
	}
});

test('statistics: temperatures from a thermal data set are drawn (RRD made like collectd does)', async ({
	page,
}) => {
	test.setTimeout(slow(180_000));
	const rpc = await api();
	const before = await rpc.uci.getAll('collectd');
	// The lab VM has no thermal zones, so write the data set the thermal plugin would:
	// <host>/thermal-<zone>/temperature.rrd with one gauge "value".
	const host = (await rpc.system.board()).hostname;
	const dir = `/tmp/rrd/${host}/thermal-thermal_zone0`;
	const file = `${dir}/temperature.rrd`;
	await rpc.file.exec('/etc/init.d/collectd', ['stop']);
	await rpc.file.exec('/bin/rm', ['-rf', '/tmp/rrd']);
	await rpc.file.exec('/bin/mkdir', ['-p', dir]);
	const now = Math.floor(Date.now() / 1000);
	const start = now - 400;
	const create = await rpc.file.exec('/usr/bin/rrdtool', [
		'create',
		file,
		'--start',
		String(start),
		'--step',
		'10',
		'DS:value:GAUGE:20:U:U',
		'RRA:AVERAGE:0.5:1:100',
	]);
	expect(create.code ?? 0).toBe(0);
	for (let i = 1; i <= 30; i++) {
		const t = start + i * 10;
		const u = await rpc.file.exec('/usr/bin/rrdtool', ['update', file, `${t}:${40 + (i % 5)}`]);
		expect(u.code ?? 0).toBe(0);
	}
	// Only the stored data matters for reading; the config names the directory.
	await rpc.uci.add('collectd', 'plugin', { enable: '1', DataDir: '/tmp/rrd' }, 'rrdtool');
	await rpc.uci.apply(false);

	try {
		await login(page, 'status/statistics');
		await page.getByTestId('stat-range').selectOption('600');
		await show(page, 'Temperature');
		const chart = page.getByTestId('stat-chart-thermal-thermal_zone0');
		await expect(chart.locator('svg path[stroke="var(--viz-1)"]')).toHaveAttribute(
			'd',
			/^M[^L]*L/,
			{
				timeout: slow(60_000),
			},
		);
		const t = await series(rpc, { plugin: 'thermal', instance: 'thermal_zone0', since: 600 });
		expect(t.series).toHaveLength(1);
		expect(
			t.series[0]!.values.filter((v) => v !== null).every((v) => v! >= 40 && v! <= 44),
		).toBe(true);
	} finally {
		await restoreConfig(rpc, 'collectd', before);
		await rpc.uci.apply(false);
		await rpc.file.exec('/bin/rm', ['-rf', '/tmp/rrd']);
	}
});

appChecks({
	id: 'statistics',
	route: 'status/statistics',
	username: 'e2estatview',
	ready: 'stat-running',
	readonlyControls: ['stat-start', 'stat-stop', 'stat-restart', 'stat-enable', 'stat-disable'],
	control: { object: 'nuci.statistics', method: 'service', args: { action: 'stop' } },
	config: { name: 'collectd', section: 'globals', option: 'Interval', value: '7' },
});
