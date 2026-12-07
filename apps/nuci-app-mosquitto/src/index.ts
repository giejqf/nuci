// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-mosquitto: Mosquitto MQTT broker (services/mosquitto).

import { registerSveltePage } from '@nuci/app-kit';
import Mosquitto from './Mosquitto.svelte';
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
	id: 'mosquitto',
	path: 'services/mosquitto',
	title: 'Mosquitto MQTT',
	titleKey: 'mosquitto.nav',
	component: Mosquitto,
	css,
	messages,
});
