// SPDX-License-Identifier: Apache-2.0

import { asString } from '@nuci/ui';
import type { UciStore, UciValue } from '@nuci/uci';

/** Remember a section's options; the returned function stages them again (Cancel in a dialog). */
export function remember(uci: UciStore, config: string, section: string): () => void {
	const options = () =>
		Object.fromEntries(
			Object.entries(uci.getSection(config, section) ?? {}).filter(
				([k]) => !k.startsWith('.'),
			),
		) as Record<string, UciValue>;
	const before = options();
	return () => {
		const now = options();
		for (const key of new Set([...Object.keys(before), ...Object.keys(now)]))
			if (asString(now[key]) !== asString(before[key]))
				uci.set(config, section, key, before[key] ?? null);
	};
}
