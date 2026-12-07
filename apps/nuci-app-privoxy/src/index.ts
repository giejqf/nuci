// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-privoxy: Privoxy filtering web proxy (services/privoxy).

import { registerSveltePage } from '@nuci/app-kit';
import Privoxy from './Privoxy.svelte';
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
	id: 'privoxy',
	path: 'services/privoxy',
	title: 'Privoxy',
	titleKey: 'privoxy.nav',
	component: Privoxy,
	css,
	messages,
});
