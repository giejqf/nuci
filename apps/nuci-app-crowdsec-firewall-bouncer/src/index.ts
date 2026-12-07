// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-crowdsec-firewall-bouncer: Crowdsec (services/crowdsec-firewall-bouncer).

import { registerSveltePage } from '@nuci/app-kit';
import Crowdsec from './Crowdsec.svelte';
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
	id: 'crowdsec-firewall-bouncer',
	path: 'services/crowdsec-firewall-bouncer',
	title: 'CrowdSec firewall bouncer',
	titleKey: 'crowdsec-firewall-bouncer.nav',
	component: Crowdsec,
	css,
	messages,
});
