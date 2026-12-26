// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { lucideImports } from '../packages/ui/vite/lucide-imports.ts';

const ROOT = join(import.meta.dirname, '..');

type Hook = (code: string, id: string) => { code: string } | null;
function plugin(): Hook {
	const p = lucideImports();
	(p.configResolved as (c: { root: string }) => void)({ root: join(ROOT, 'packages/ui') });
	return p.transform as Hook;
}

it('imports renamed icons from their own file, too', () => {
	const out = plugin()("import { Play, Trash2 } from '@lucide/svelte';", 'a.svelte')!.code;
	expect(out).toMatch(/import Play from ".*\/play\.svelte";/);
	expect(out).toMatch(/import Trash2 from ".*\/trash-2\.js";/);
	expect(out).not.toContain("'@lucide/svelte'");
});

// One icon the plugin does not know makes a test or the dev server load all of them.
it('knows every icon in use', () => {
	const transform = plugin();
	const files = execFileSync(
		'git',
		[
			'grep',
			'-lE',
			'--untracked',
			"from '@lucide/svelte'",
			'--',
			'apps/*.svelte',
			'packages/*.svelte',
		],
		{ cwd: ROOT, encoding: 'utf8' },
	)
		.trim()
		.split('\n');
	expect(files.length).toBeGreaterThan(20);
	const left = files.filter((f) => {
		const code = readFileSync(join(ROOT, f), 'utf8');
		return /import\s+(?!type)[^;]*from\s*'@lucide\/svelte'/.test(
			transform(code, join(ROOT, f))?.code ?? code,
		);
	});
	expect(left).toEqual([]);
});
