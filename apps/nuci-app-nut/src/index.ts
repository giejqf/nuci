// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-nut: Network UPS Tools (services/nut).

import { registerSveltePage } from '@nuci/app-kit';
import Nut from './Nut.svelte';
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
	id: 'nut',
	path: 'services/nut',
	title: 'Network UPS Tools',
	titleKey: 'nut.nav',
	component: Nut,
	css,
	messages,
});
