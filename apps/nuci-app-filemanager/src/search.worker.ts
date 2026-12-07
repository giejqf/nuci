// SPDX-License-Identifier: Apache-2.0
import { unhex } from './editor';
export interface SearchRequest {
	kind: 'text' | 'hex' | 'regexp';
	pattern: string;
	data: Uint8Array;
}
export interface SearchResult {
	matches: number[];
	error?: boolean;
}
self.onmessage = (event: MessageEvent<SearchRequest>) => {
	const { kind, pattern, data } = event.data;
	const matches: number[] = [];
	try {
		if (!pattern || pattern.length > 4096) throw Error();
		if (kind === 'regexp') {
			const value = new TextDecoder().decode(data),
				regex = new RegExp(pattern, 'gu');
			let m: RegExpExecArray | null;
			while ((m = regex.exec(value)) && matches.length < 1000) {
				matches.push(new TextEncoder().encode(value.slice(0, m.index)).length);
				if (!m[0].length) regex.lastIndex++;
			}
		} else {
			const needle = kind === 'hex' ? unhex(pattern) : new TextEncoder().encode(pattern);
			if (!needle.length) throw Error();
			for (let i = 0; i <= data.length - needle.length && matches.length < 1000; i++) {
				let equal = true;
				for (let j = 0; j < needle.length; j++)
					if (data[i + j] !== needle[j]) {
						equal = false;
						break;
					}
				if (equal) matches.push(i);
			}
		}
		self.postMessage({ matches } satisfies SearchResult);
	} catch {
		self.postMessage({ matches: [], error: true } satisfies SearchResult);
	}
};
