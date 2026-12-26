// SPDX-License-Identifier: Apache-2.0
import type { Resource } from './api';
import type { Operation } from './operations';

const real = (tags: string[] | undefined) => (tags ?? []).filter((tag) => tag !== '<none>:<none>');
/** Docker's own short form of an ID. */
export const shortId = (id: string) => id.replace(/^sha256:/, '').slice(0, 12);

export const nameOf = (row: Resource): string => row.name || real(row.tags)[0] || shortId(row.id);

/** What the Engine is asked about: IDs stay valid when somebody renames the resource. */
export function referenceOf(op: Operation, row: Resource): string {
	// Removing or saving an image by its ID would lose or miss its tags.
	return op.id.startsWith('image.') && op.id !== 'image.commit'
		? (real(row.tags)[0] ?? row.id)
		: row.id;
}

export interface Port {
	private: number;
	public?: number | null;
	protocol: string;
	ip?: string;
}

/** Published and exposed ports; the IPv6 twin of an IPv4 port is left out. */
export function portList(ports: Port[] | undefined): string[] {
	const out = (ports ?? []).map((p) => {
		const inside = `${p.private}/${p.protocol}`;
		if (!p.public) return inside;
		const any = !p.ip || p.ip === '0.0.0.0' || p.ip === '::';
		const ip = any ? '' : `${p.ip!.includes(':') ? `[${p.ip}]` : p.ip}:`;
		return `${ip}${p.public} → ${inside}`;
	});
	return [...new Set(out)];
}
