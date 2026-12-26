// SPDX-License-Identifier: Apache-2.0
//
// i18n catalog extraction (AGENTS.md D12, Phase 6).
//
//   node tools/i18n-extract.mjs              report unused English keys
//   node tools/i18n-extract.mjs --template de
//       write packages/i18n/locales/de.json: every English key, keeping
//       existing translations, new ones empty ("" falls back to English)
//
// Keys built at runtime (t(`wireless.enc.${x}`)) are recognised by their
// literal prefix, those built from another key (`${label}_help`) by their
// ending, so they are not reported as unused. The catalogs of the apps are
// checked the same way.

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EN = join(ROOT, 'packages/i18n/en.json');
const LOCALES = join(ROOT, 'packages/i18n/locales');
const DIRS = ['apps/web/src', 'packages/ui/src', 'packages/rpc/src'];

const catalog = JSON.parse(readFileSync(EN, 'utf8'));

function* files(dir) {
	for (const e of readdirSync(dir)) {
		const p = join(dir, e);
		if (statSync(p).isDirectory()) yield* files(p);
		else if (/\.(ts|svelte)$/.test(p) && !/\.test\.ts$/.test(p)) yield p;
	}
}

/** The keys that the sources in these directories name, whole or by their literal prefix. */
function usage(dirs) {
	const used = new Set();
	const prefixes = new Set();
	const suffixes = new Set();
	for (const dir of dirs) {
		for (const f of files(join(ROOT, dir))) {
			const src = readFileSync(f, 'utf8');
			for (const m of src.matchAll(/['"`]([a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)+)['"`]/gi))
				used.add(m[1]);
			for (const m of src.matchAll(/`([a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)*[._-])\$\{/gi))
				prefixes.add(m[1]);
			for (const m of src.matchAll(/\}([._-][a-z0-9_.-]+)`/gi)) suffixes.add(m[1]);
		}
	}
	const known = (k) => used.has(k) || [...prefixes].some((p) => k.startsWith(p));
	return (k) =>
		known(k) || [...suffixes].some((s) => k.endsWith(s) && known(k.slice(0, -s.length)));
}

const APPS = readdirSync(join(ROOT, 'apps'))
	.filter((d) => d.startsWith('nuci-app-') && existsSync(join(ROOT, 'apps', d, 'src/en.json')))
	.map((d) => join('apps', d, 'src'));
const inCore = usage(DIRS);
const inApps = usage(APPS);
// Apps use the host's catalog for the shared texts only.
const isUsed = (k) => inCore(k) || (k.startsWith('ui.') && inApps(k));
const arg = process.argv.indexOf('--template');

if (arg > 0) {
	const locale = process.argv[arg + 1];
	if (!locale || !/^[a-z]{2}(-[A-Z]{2})?$/.test(locale)) {
		console.error('usage: --template <locale>, e.g. de or pt-BR');
		process.exit(2);
	}
	mkdirSync(LOCALES, { recursive: true });
	const out = join(LOCALES, `${locale}.json`);
	const existing = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
	const merged = Object.fromEntries(
		Object.keys(catalog)
			.sort()
			.map((k) => [k, existing[k] ?? '']),
	);
	writeFileSync(out, JSON.stringify(merged, null, '\t') + '\n');
	const done = Object.values(merged).filter(Boolean).length;
	console.log(`wrote ${out}: ${done}/${Object.keys(merged).length} translated`);
} else {
	const unused = Object.keys(catalog)
		.filter((k) => !isUsed(k))
		.sort();
	console.log(`${Object.keys(catalog).length} keys, ${unused.length} unused`);
	for (const k of unused) console.log(`  unused: ${k}`);
	for (const dir of APPS) {
		const own = usage([dir]);
		const manifest = readFileSync(join(ROOT, dir, '../manifest.json'), 'utf8');
		for (const k of Object.keys(JSON.parse(readFileSync(join(ROOT, dir, 'en.json'), 'utf8'))))
			if (!own(k) && !manifest.includes(`"${k}"`)) unused.push(`${dir}: ${k}`);
	}
	const apps = unused.filter((k) => k.startsWith('apps/'));
	for (const k of apps) console.log(`  unused: ${k}`);
	process.exit(unused.length ? 1 : 0);
}
