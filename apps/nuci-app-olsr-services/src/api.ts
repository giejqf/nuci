// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface AnnouncedService {
	url: string;
	protocol: string;
	description: string;
	/** Address of the router that offers it; empty for this router. */
	source: string;
	own: boolean;
	proto: 'ipv4' | 'ipv6';
}

export interface ServicesResponse {
	v4_configured: boolean;
	v6_configured: boolean;
	services: AnnouncedService[];
}

export const olsrServicesApi = (host: HostContext) => ({
	list: () => host.call<ServicesResponse>('nuci.olsr-services', 'list'),
});
