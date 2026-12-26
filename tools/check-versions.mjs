// SPDX-License-Identifier: Apache-2.0
//
// Versions that are written in more than one place must agree (ADR-0018):
//  - every app: feed Makefile, manifest.json and package.json, and its id
//  - feed/nuci-app.mk never asks for a core package newer than this checkout
//  - live files name the OpenWrt release pinned in tools/openwrt-version
// Run by `pnpm lint`.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Packages without an application directory: core and compatibility names. */
const FEED_ONLY = new Set([
	'nuci',
	'nuci-base',
	'rpcd-mod-nuci',
	'nuci-app-alist',
	'nuci-app-qos-legacy',
]);
/** Files that describe the current target. History (AGENTS.md, docs/) keeps its versions. */
const LIVE = ['README.md', '.github/workflows', 'tools', 'feed'];

const variable = (makefile, name) => new RegExp(`^${name}:=(.*)$`, 'm').exec(makefile)?.[1].trim();

/** apk order for the plain X.Y.Z-rN versions used here. */
export function compareVersions(a, b) {
	const parts = (v) => v.split(/[.-]r?/).map(Number);
	const [x, y] = [parts(a), parts(b)];
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return d;
	}
	return 0;
}

/** Tracked and new files; never the SDK, Image Builder and VM trees below tools/. */
function files(root) {
	return execFileSync(
		'git',
		['ls-files', '--cached', '--others', '--exclude-standard', '--', ...LIVE],
		{ cwd: root, encoding: 'utf8' },
	)
		.split('\n')
		.filter((path) => path && existsSync(join(root, path)));
}

export function checkVersions(root) {
	const problems = [];
	const read = (path) => readFileSync(join(root, path), 'utf8');
	const json = (path) => (existsSync(join(root, path)) ? JSON.parse(read(path)) : {});
	const feed = readdirSync(join(root, 'feed'), { withFileTypes: true })
		.filter((e) => e.isDirectory() && existsSync(join(root, 'feed', e.name, 'Makefile')))
		.map((e) => e.name);
	const apps = readdirSync(join(root, 'apps')).filter((n) => n.startsWith('nuci-app-'));

	for (const name of feed) {
		const makefile = read(`feed/${name}/Makefile`);
		const version = variable(makefile, 'PKG_VERSION') ?? '';
		if (!/^\d+\.\d+\.\d+$/.test(version))
			problems.push(`feed/${name}: PKG_VERSION "${version}" is not X.Y.Z`);
		if (!/^[1-9]\d*$/.test(variable(makefile, 'PKG_RELEASE') ?? ''))
			problems.push(`feed/${name}: PKG_RELEASE must be a positive integer`);
		if (FEED_ONLY.has(name)) continue;
		if (!apps.includes(name)) {
			problems.push(`feed/${name}: no apps/${name}`);
			continue;
		}
		const id = name.slice('nuci-app-'.length);
		const manifest = json(`apps/${name}/manifest.json`);
		for (const [where, value] of [
			['feed NUCI_APP_ID', variable(makefile, 'NUCI_APP_ID')],
			['manifest id', manifest.id],
		])
			if (value !== id) problems.push(`${name}: ${where} is "${value}", expected "${id}"`);
		for (const [where, value] of [
			['manifest.json', manifest.version],
			['package.json', json(`apps/${name}/package.json`).version],
		])
			if (value !== version)
				problems.push(`${name}: ${where} has version ${value}, the feed ${version}`);
	}
	for (const name of apps)
		if (!feed.includes(name)) problems.push(`apps/${name}: no feed/${name}/Makefile`);

	const shared = read('feed/nuci-app.mk');
	for (const [, name, wanted] of shared.matchAll(/([\w-]+) \(>=([\d.]+-r\d+)\)/g)) {
		const makefile = existsSync(join(root, 'feed', name, 'Makefile'))
			? read(`feed/${name}/Makefile`)
			: '';
		const have = `${variable(makefile, 'PKG_VERSION')}-r${variable(makefile, 'PKG_RELEASE')}`;
		if (makefile && compareVersions(wanted, have) > 0)
			problems.push(
				`feed/nuci-app.mk: needs ${name} ${wanted}, this checkout builds ${have}`,
			);
	}

	const pin = read('tools/openwrt-version').trim();
	const series = pin.split('.').slice(0, 2).join('\\.');
	const release = new RegExp(`\\b${series}\\.\\d+\\b`, 'g');
	for (const path of files(root)) {
		if (!/(\.(md|ya?ml|sh|mjs|js|ts|py|txt|mk)|Makefile)$/.test(path)) continue;
		if (path === 'tools/check-versions.test.ts') continue; // made-up versions
		read(path)
			.split('\n')
			.forEach((line, i) => {
				for (const [found] of line.matchAll(release))
					if (found !== pin && !line.includes('since '))
						problems.push(
							`${path}:${i + 1}: names OpenWrt ${found}, the target is ${pin}`,
						);
			});
	}
	return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const problems = checkVersions(resolve(import.meta.dirname, '..'));
	for (const p of problems) console.error(p);
	if (problems.length) process.exit(1);
	console.log('versions: consistent');
}
