// SPDX-License-Identifier: Apache-2.0
import { defineProject } from 'vitest/config';

// Named files only: tools/ also holds unpacked SDK and Image Builder trees.
export default defineProject({
	test: {
		name: 'tools',
		include: [
			'check-versions.test.ts',
			'ucode-regex.test.ts',
			'lucide-imports.test.ts',
			'eslint/nuci-ui.test.ts',
		],
	},
});
