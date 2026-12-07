// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-natmap: NATMap port mapping (services/natmap).

import { registerSveltePage } from '@nuci/app-kit';
import Natmap from './Natmap.svelte';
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
	id: 'natmap',
	path: 'services/natmap',
	title: 'NATMap',
	titleKey: 'natmap.nav',
	component: Natmap,
	css,
	messages,
});
