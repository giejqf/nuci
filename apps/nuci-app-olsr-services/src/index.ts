// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-olsr-services: OLSR nameservice announced services (services/olsr-services).

import { registerSveltePage } from '@nuci/app-kit';
import OlsrServices from './OlsrServices.svelte';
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
	id: 'olsr-services',
	path: 'services/olsr-services',
	title: 'OLSR Services',
	titleKey: 'olsr_services.nav',
	component: OlsrServices,
	css,
	messages,
});
