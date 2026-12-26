// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

const DOMAIN = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export const email: Validator = (v) =>
	v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'acme.email_invalid';

/** A full name; `*.` in front only where a DNS record is checked. */
export const domainName =
	(wildcards: () => boolean): Validator =>
	(v) =>
		v === ''
			? null
			: !DOMAIN.test(v)
				? 'acme.domain_invalid'
				: v.startsWith('*') && !wildcards()
					? 'acme.wildcard_dns'
					: null;

/** A CA name that acme.sh knows or the https address of its directory. */
export const server: Validator = (v) =>
	v === '' || /^(https:\/\/\S+|[a-z0-9_]+)$/i.test(v) ? null : 'acme.server_invalid';

export const profile: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_-]{1,64}$/.test(v) ? null : 'acme.profile_invalid';
