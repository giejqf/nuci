// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export type HashMethod = 'plain' | 'md5' | 'sha256' | 'sha512' | 'bcrypt';

export interface Radicale3Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface Radicale3Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	custom_config: boolean;
	capabilities: {
		/** python3-openssl is installed. */
		ssl: boolean;
		/** python3-bcrypt is installed. */
		bcrypt: boolean;
	};
	job: Radicale3Job;
}

export interface Radicale3EncryptResult {
	method: string;
	encrypted_password: string;
}

export const radicale3Api = (host: HostContext) => ({
	status: () => host.call<Radicale3Status>('nuci.radicale3', 'status'),
	encrypt: (method: HashMethod, password: string) =>
		host.call<Radicale3EncryptResult>('nuci.radicale3', 'encrypt', { method, password }),
	service: (action: ServiceAction) =>
		host.call<Radicale3Job>('nuci.radicale3', 'service', { action }),
});
