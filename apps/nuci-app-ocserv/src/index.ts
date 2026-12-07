// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-ocserv: OpenConnect VPN server (services/ocserv).

import { registerSveltePage } from '@nuci/app-kit';
import Ocserv from './Ocserv.svelte';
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
	id: 'ocserv',
	path: 'services/ocserv',
	title: 'OpenConnect VPN',
	titleKey: 'ocserv.nav',
	component: Ocserv,
	css,
	messages,
});
