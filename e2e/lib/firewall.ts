// SPDX-License-Identifier: Apache-2.0
// Let a spec's own test network through the router's firewall.

import { expect } from '@playwright/test';
import type { createRpc } from '../../packages/rpc/src/index.ts';

type Rpc = ReturnType<typeof createRpc>;

/**
 * Put nftables rules in front of fw4's own ones and return the clean-up. They go
 * into files that fw4 includes: a rule from `nft insert` is lost as soon as
 * anything on the router reloads the firewall.
 */
export async function openFirewall(
	rpc: Rpc,
	name: string,
	rules: { input?: string[]; output?: string[] },
): Promise<() => Promise<void>> {
	const exec = async (command: string, ...params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command} ${params.join(' ')}: ${r.stderr}`).toBe(0);
	};
	const files = Object.entries(rules).map(([chain, lines]) => {
		const dir = `/usr/share/nftables.d/chain-pre/${chain}`;
		return { dir, path: `${dir}/nuci-e2e-${name}.nft`, text: `${lines.join('\n')}\n` };
	});
	const close = async () => {
		await exec('/bin/rm', '-f', ...files.map((f) => f.path));
		await exec('/sbin/fw4', '-q', 'reload');
	};
	try {
		for (const f of files) {
			await exec('/bin/mkdir', '-p', f.dir);
			await rpc.file.write(f.path, f.text);
		}
		await exec('/sbin/fw4', '-q', 'reload');
	} catch (e) {
		await close();
		throw e;
	}
	return close;
}
