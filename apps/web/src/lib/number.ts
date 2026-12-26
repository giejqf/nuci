// SPDX-License-Identifier: Apache-2.0

import { getLocale } from '@nuci/i18n';

/** A number with a fixed count of decimals, written as the language does. */
export const fixed = (v: number, digits: number): string =>
	v.toLocaleString(getLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
