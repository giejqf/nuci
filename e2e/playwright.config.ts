// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { slow } from './lib/timing';

const port = process.env.NUCI_HTTP_PORT ?? '8080';

// The standard Image Builder lab can run the core suites and its selected
// app specs. Custom labs keep the full inventory for targeted app testing.
const imageApps = readFileSync(new URL('../tools/imagebuilder/apps.txt', import.meta.url), 'utf8')
	.trim()
	.split(/\s+/)
	.map((pkg) => `**/${pkg.slice('nuci-'.length)}.spec.ts`);

export default defineConfig({
	testDir: './tests',
	timeout: slow(60_000),
	expect: { timeout: slow(15_000) },
	// One router: tests share state, so run them serially.
	workers: 1,
	fullyParallel: false,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		trace: 'retain-on-failure',
	},
	projects: [
		{
			name: 'chromium',
			testMatch:
				process.env.NUCI_E2E_IMAGE === '1'
					? [/\/(?!app-)[^/]+\.spec\.ts$/, ...imageApps]
					: '**/*.spec.ts',
			use: { ...devices['Desktop Chrome'] },
			testIgnore: /upgrade\.spec\.ts/,
		},
		// Reflashes the router: only after everything else has passed.
		{
			name: 'upgrade',
			use: { ...devices['Desktop Chrome'] },
			testMatch: /upgrade\.spec\.ts/,
			dependencies: ['chromium'],
			retries: 0,
		},
	],
});
