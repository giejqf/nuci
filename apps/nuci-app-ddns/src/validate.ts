// SPDX-License-Identifier: Apache-2.0
// What ddns-scripts accepts (dynamic_dns_updater.sh ends the service otherwise).

import { validators, type Validator } from '@nuci/ui';
import type { Provider } from './api';

/** Characters ddns-scripts allows in `domain` (host@domain, wildcards). */
export const domain: Validator = (v) =>
	v === '' || /^[@A-Za-z0-9._*-]{1,253}$/.test(v) ? null : 'validate.hostname';

export const url: Validator = (v) =>
	v === '' || /^https?:\/\/[^\s"'<>\\]+$/.test(v) ? null : 'ddns.invalid_url';

/** ddns-scripts never checks more often than every five minutes. */
export const interval = (minutes: boolean): Validator =>
	minutes ? validators.integer(5, 44_640) : validators.integer(1, 744);

/** Whether the update URL has a [NAME] placeholder that must be filled. */
export function needs(
	providers: Provider[],
	service: string,
	updateUrl: string,
	name: 'USERNAME' | 'PASSWORD',
): boolean {
	return service
		? (providers.find((p) => p.name === service)?.needs?.includes(name) ?? false)
		: updateUrl.includes(`[${name}]`);
}
