// SPDX-License-Identifier: Apache-2.0
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import nuciUi from './tools/eslint/nuci-ui.js';

export default ts.config(
	{
		ignores: [
			'.claude/**',
			'**/dist/',
			'**/node_modules/',
			'tools/qemu/',
			'tools/sdk/',
			'tools/imagebuilder/cache/',
			'tools/imagebuilder/work/',
			'e2e/test-results/',
			'e2e/playwright-report/',
		],
	},
	js.configs.recommended,
	...ts.configs.recommended,
	...svelte.configs.recommended,
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.node },
		},
		rules: {
			// `any` needs an explanatory comment (AGENTS.md §5); use eslint-disable-next-line with a reason.
			'@typescript-eslint/no-explicit-any': 'error',
			'@typescript-eslint/no-unused-vars': [
				'error',
				{ argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
			],
		},
	},
	{
		files: ['**/*.svelte'],
		rules: {
			// Assigning a $bindable prop updates the parent; core ESLint cannot see that.
			'no-useless-assignment': 'off',
		},
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: {
			parserOptions: {
				parser: ts.parser,
				extraFileExtensions: ['.svelte'],
			},
		},
	},
	{
		// Pages and apps are built from @nuci/ui (ADR-0018). The shell and the
		// components themselves are where the raw elements live.
		files: ['apps/*/src/**/*.svelte'],
		ignores: ['apps/web/src/shell/**'],
		plugins: { nuci: nuciUi },
		rules: {
			'nuci/no-raw-elements': 'error',
			'nuci/no-component-classes': 'error',
			'nuci/icon-size': 'error',
			'nuci/fields-grid': 'error',
			'svelte/no-inline-styles': 'error',
			// Dialogs are <Modal>; the browser's own block the page and the apply countdown.
			'no-alert': 'error',
		},
	},
	{
		// Pages reach the router through @nuci/rpc or the host only (AGENTS.md §10.3).
		files: ['apps/nuci-app-*/src/**', 'apps/web/src/pages/**'],
		rules: {
			'no-restricted-globals': [
				'error',
				...['fetch', 'XMLHttpRequest', 'EventSource', 'WebSocket'].map((name) => ({
					name,
					message: 'Use @nuci/rpc (core) or the HostContext (apps).',
				})),
			],
		},
	},
);
