// SPDX-License-Identifier: Apache-2.0
import { t } from '@nuci/i18n';

/**
 * What to tell the user about a failure: the text for its status code when it
 * comes from the router (RpcError), the error's own message otherwise.
 */
export function errorText(e: unknown): string {
	const key = (e as { messageKey?: unknown } | null)?.messageKey;
	return typeof key === 'string' ? t(key) : String((e as Error | null)?.message ?? e);
}
