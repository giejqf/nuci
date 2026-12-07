// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export interface Sample {
	counts: { cats: number | null; dogs: number | null; parakeets: number | null };
	synthetic: boolean;
	missing: null;
}
export interface Entry {
	id: 'text' | 'numbers';
	value: string | number;
	items: (string | number)[];
}
export const exampleApi = (host: HostContext) => ({
	sample: () => host.call<Sample>('nuci.example', 'sample'),
	dataset: () => host.call<{ entries: Entry[] }>('nuci.example', 'dataset'),
	echo: (text: string) =>
		host.call<{ text: string; bytes: number }>('nuci.example', 'echo', { text }),
});
