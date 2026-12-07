// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-omcproxy: omcproxy IGMPv3/MLDv2 multicast proxy (services/omcproxy).

import { registerSveltePage } from '@nuci/app-kit';
import Omcproxy from './Omcproxy.svelte';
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
	id: 'omcproxy',
	path: 'services/omcproxy',
	title: 'omcproxy',
	titleKey: 'omcproxy.nav',
	component: Omcproxy,
	css,
	messages,
});
