// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-lxc: LXC containers (services/lxc).

import { registerSveltePage } from '@nuci/app-kit';
import Lxc from './Lxc.svelte';
import css from './app.css?inline';
import en from './en.json';

// Translations ship with the app (locales/<locale>.json); English is the source.
const locales = import.meta.glob<Record<string, string>>('./locales/*.json', {
	eager: true,
	import: 'default',
});
const messages: Record<string, Record<string, string>> = { en };
for (const [path, catalog] of Object.entries(locales))
	messages[path.replace(/^.*\/(.+)\.json$/, '$1')] = catalog;

registerSveltePage({
	id: 'lxc',
	path: 'services/lxc',
	title: 'LXC containers',
	titleKey: 'lxc.nav',
	component: Lxc,
	css,
	messages,
});
