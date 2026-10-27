// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.acme (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.acme.json).

import type { HostContext } from '@nuci/app-sdk';

export type FileKind = 'crt' | 'key' | 'fullchain' | 'combined' | 'chain';

export interface CertEntry {
	/** The uci section; null: a certificate in /etc/ssl/acme no section claims. */
	section: string | null;
	domains: string[];
	enabled: boolean;
	/** An issuance or renewal of this certificate is running. */
	running: boolean;
	issued: boolean;
	/** Paths of the files that exist. */
	files: Partial<Record<FileKind, string>>;
	/** Failed first issuances (the package moves their state aside). */
	failed: { count: number; last: number | null };
	subject?: string;
	issuer?: string;
	/** Epoch seconds. */
	not_before?: number | null;
	not_after?: number | null;
	/** "EC P-256", "RSA 2048", … */
	key?: string | null;
	serial?: string;
	/** Issued by a CA that calls itself a test (staging) CA. */
	staging?: boolean;
	expired?: boolean;
}
export interface LogLine {
	time: string;
	level: string;
	text: string;
}
export interface Status {
	installed: boolean;
	/** The router's clock, epoch seconds. */
	now: number;
	/** An account email is configured. */
	email: boolean;
	running: boolean;
	/** The nightly renewal (cron entry) is in place. */
	scheduled: boolean;
	/** The init script starts at boot, which puts the cron entry back. */
	boot: boolean;
	certs: CertEntry[];
	log: LogLine[];
	job: { name: string; running: boolean; rc?: number | null };
}
export interface ProviderOption {
	name: string;
	title: string;
	optional: boolean;
}
export interface Provider {
	id: string;
	name: string;
	site: string | null;
	options: ProviderOption[];
	alt: ProviderOption[];
}
export interface Providers {
	/** acme-acmesh-dnsapi is installed. */
	installed: boolean;
	providers: Provider[];
}

export const acmeApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.acme', 'status'),
	providers: () => host.call<Providers>('nuci.acme', 'providers'),
	renew: () => host.call<{ name: string; running: boolean }>('nuci.acme', 'renew'),
	abort: () => host.call<{ name: string; running: boolean }>('nuci.acme', 'abort'),
	schedule: (enable: boolean) =>
		host.call<{ name: string; running: boolean }>('nuci.acme', 'schedule', { enable }),
});
