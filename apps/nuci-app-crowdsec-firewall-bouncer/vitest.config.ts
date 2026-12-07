// SPDX-License-Identifier: Apache-2.0
import { defineProject } from 'vitest/config';
export default defineProject({
	test: { name: '@nuci/app-crowdsec-firewall-bouncer', include: ['src/**/*.test.ts'] },
});
