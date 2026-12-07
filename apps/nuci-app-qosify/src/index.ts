// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-qosify: Qosify CAKE/eBPF traffic shaping (network/qosify).

import { registerSveltePage } from '@nuci/app-kit';
import Qosify from './Qosify.svelte';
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
	id: 'qosify',
	path: 'network/qosify',
	title: 'Qosify',
	titleKey: 'qosify.nav',
	component: Qosify,
	css,
	messages,
});
