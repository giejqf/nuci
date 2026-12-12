// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const tools = join(import.meta.dirname, '../../tools');
export const openwrtVersion =
	process.env.OPENWRT_VERSION || readFileSync(join(tools, 'openwrt-version'), 'utf8').trim();

export function firmwareImage(kind: 'sysupgrade' | 'asu'): string {
	const suffix = process.env.NUCI_TARGET === 'armsr/armv8' ? '-armv8' : '';
	return join(tools, 'qemu/images', `${kind}-${openwrtVersion}${suffix}.img.gz`);
}
