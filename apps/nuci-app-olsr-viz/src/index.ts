// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-olsr-viz: OLSR mesh topology visualizer (network/olsr-viz).

import { registerSveltePage } from '@nuci/app-kit';
import OlsrViz from './OlsrViz.svelte';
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
	id: 'olsr-viz',
	path: 'network/olsr-viz',
	title: 'OLSR Topology',
	titleKey: 'olsr_viz.nav',
	component: OlsrViz,
	css,
	messages,
});
