// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkVersions, compareVersions } from './check-versions.mjs';

let root = '';
const put = (path: string, text: string) => {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
};
const makefile = (version: string, release: string, id = '') =>
	`${id && `NUCI_APP_ID:=${id}\n`}PKG_VERSION:=${version}\nPKG_RELEASE:=${release}\n`;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'nuci-versions-'));
	execFileSync('git', ['init', '-q', root]);
	put('tools/openwrt-version', '25.12.7\n');
	put('README.md', 'Runs on OpenWrt 25.12.7.\n');
	put('feed/nuci-app.mk', 'EXTRA_DEPENDS:=nuci-base (>=1.2.0-r3)\n');
	put('feed/nuci-base/Makefile', makefile('1.2.0', '3'));
	put('feed/nuci-app-a/Makefile', makefile('1.0.0', '1', 'a'));
	put('apps/nuci-app-a/manifest.json', '{"id":"a","version":"1.0.0"}');
	put('apps/nuci-app-a/package.json', '{"version":"1.0.0"}');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('checkVersions', () => {
	it('accepts a consistent checkout', () => expect(checkVersions(root)).toEqual([]));

	it('reports an app whose files disagree', () => {
		put('apps/nuci-app-a/manifest.json', '{"id":"b","version":"0.9.0"}');
		expect(checkVersions(root)).toEqual([
			'nuci-app-a: manifest id is "b", expected "a"',
			'nuci-app-a: manifest.json has version 0.9.0, the feed 1.0.0',
		]);
	});

	it('reports apps without a package and packages without an app', () => {
		put('apps/nuci-app-b/manifest.json', '{}');
		put('feed/nuci-app-c/Makefile', makefile('1.0.0', 'r1', 'c'));
		expect(checkVersions(root)).toEqual([
			'feed/nuci-app-c: PKG_RELEASE must be a positive integer',
			'feed/nuci-app-c: no apps/nuci-app-c',
			'apps/nuci-app-b: no feed/nuci-app-b/Makefile',
		]);
	});

	it('reports a minimum core version that this checkout does not build', () => {
		put('feed/nuci-base/Makefile', makefile('1.2.0', '2'));
		expect(checkVersions(root)[0]).toContain('needs nuci-base 1.2.0-r3');
	});

	it('reports other OpenWrt releases in live files only', () => {
		put('README.md', 'Runs on 25.12.6.\nHas worked since 25.12.0.\n');
		put('docs/history.md', 'Tested on 25.12.1.\n');
		expect(checkVersions(root)).toEqual([
			'README.md:1: names OpenWrt 25.12.6, the target is 25.12.7',
		]);
	});
});

it('orders versions like apk', () => {
	expect(compareVersions('0.5.0-r10', '0.5.0-r9')).toBeGreaterThan(0);
	expect(compareVersions('0.5.0-r1', '0.5.0-r1')).toBe(0);
	expect(compareVersions('0.4.9-r9', '0.5.0-r1')).toBeLessThan(0);
});
