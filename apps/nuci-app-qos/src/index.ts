// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-qos: Quality of Service (qos-scripts) (network/qos).

import { registerSveltePage } from '@nuci/app-kit';
import Qos from './Qos.svelte';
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
	id: 'qos',
	path: 'network/qos',
	title: 'QoS',
	titleKey: 'qos.nav',
	component: Qos,
	css,
	messages,
});
