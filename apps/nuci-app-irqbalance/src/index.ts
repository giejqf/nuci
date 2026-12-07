// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-irqbalance: IRQ balance (services/irqbalance).

import { registerSveltePage } from '@nuci/app-kit';
import Irqbalance from './Irqbalance.svelte';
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
	id: 'irqbalance',
	path: 'services/irqbalance',
	title: 'IRQ balance',
	titleKey: 'irqbalance.nav',
	component: Irqbalance,
	css,
	messages,
});
