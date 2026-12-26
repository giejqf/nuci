// SPDX-License-Identifier: Apache-2.0
// Typed calls to the app's own ubus object (rpcd/ucode/nuci-example.uc).
import type { HostContext } from '@nuci/app-sdk';

export interface Device {
	id: string;
	name: string;
	kind: 'computer' | 'phone' | 'media' | 'other';
	address: string;
	/** MiB, null without a limit. */
	quota: number | null;
}

export const exampleApi = (host: HostContext) => ({
	devices: () => host.call<{ devices: Device[] }>('nuci.example', 'devices'),
	echo: (text: string) =>
		host.call<{ text: string; bytes: number }>('nuci.example', 'echo', { text }),
});
