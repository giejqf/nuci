// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-nextdns: NextDNS DNS-over-HTTPS proxy (services/nextdns).

import { registerSveltePage } from '@nuci/app-kit';
import Nextdns from './Nextdns.svelte';
import css from './app.css?inline';
import en from './en.json';

const locales = import.meta.glob<Record<string, string>>('./locales/*.json', {
	eager: true,
	import: 'default',
});
const messages: Record<string, Record<string, string>> = { en };
for (const [path, catalog] of Object.entries(locales))
	messages[path.replace(/^.*\/(.+)\.json$/, '$1')] = catalog;

registerSveltePage({
	id: 'nextdns',
	path: 'services/nextdns',
	title: 'NextDNS',
	titleKey: 'nextdns.nav',
	component: Nextdns,
	css,
	messages,
});
