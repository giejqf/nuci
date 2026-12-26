// SPDX-License-Identifier: Apache-2.0
import { RuleTester } from 'eslint';
import svelte from 'eslint-plugin-svelte';
import { afterAll, describe, it } from 'vitest';
import plugin from './nuci-ui.js';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({
	languageOptions: svelte.configs.base.find((c) => c.languageOptions)?.languageOptions,
});
const file = (code: string) => ({ code, filename: 'Page.svelte' });
const bad = (code: string, ...messageIds: string[]) => ({
	...file(code),
	errors: messageIds.map((messageId) => ({ messageId })),
});

tester.run('no-raw-elements', plugin.rules['no-raw-elements'], {
	valid: [file('<Button>Save</Button>'), file('<div><a href="#/x">x</a></div>')],
	invalid: [
		bad('<button>Save</button>', 'raw'),
		bad('{#if a}<div><input /></div>{/if}', 'raw'),
		bad('<h1>Again</h1>', 'raw'),
		bad('<style>p { color: red }</style>', 'raw'),
	],
});

tester.run('no-component-classes', plugin.rules['no-component-classes'], {
	valid: [
		file('<div class="flex gap-2 text-error bg-base-200 border-base-300"></div>'),
		file("<p class=\"table-cell select-none truncate {ok ? 'font-mono' : ''}\"></p>"),
		// The compared value is no class.
		file("<p class={state === 'loading' ? 'opacity-50' : ''}></p>"),
	],
	invalid: [
		bad('<span class="badge badge-success">on</span>', 'component', 'component'),
		bad('<a class="sm:btn" href="/">x</a>', 'component'),
		bad("<p class={ok ? 'text-green-600' : 'text-error'}></p>", 'colour'),
		bad('<div class="bg-[#fff]"></div>', 'colour'),
		bad('<div class="dark:bg-gray-800/50"></div>', 'colour'),
		bad('<p class:alert={on}></p>', 'component'),
	],
});

const icon = "<script>import { Play } from '@lucide/svelte';</script>";
tester.run('icon-size', plugin.rules['icon-size'], {
	valid: [
		file(`${icon}<Play size={16} class="text-success" />`),
		file(`${icon}<Other class="h-4 w-4" />`),
	],
	invalid: [
		bad(`${icon}<Play class="h-4 w-4" />`, 'class', 'class'),
		bad(`${icon}<Play size={15} />`, 'size'),
	],
});

tester.run('fields-grid', plugin.rules['fields-grid'], {
	valid: [
		file('<Fields><TextField label="a" /></Fields>'),
		file(
			'<div class="grid gap-4 xl:grid-cols-2"><Section><TextField label="a" /></Section></div>',
		),
	],
	invalid: [
		bad('<div class="grid md:grid-cols-3"><TextField label="a" /></div>', 'grid'),
		bad(
			'<div class="grid grid-cols-2">{#each xs as x (x)}<Select label={x} />{/each}</div>',
			'grid',
		),
	],
});
