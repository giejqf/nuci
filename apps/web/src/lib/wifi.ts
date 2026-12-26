// SPDX-License-Identifier: Apache-2.0
//
// Wireless settings shared by the Wireless page and the setup wizard.

import { t } from '@nuci/i18n';

export const CHANNELS: Record<string, number[]> = {
	'2g': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
	'5g': [
		36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144,
		149, 153, 157, 161, 165,
	],
	'6g': Array.from({ length: 59 }, (_, i) => 1 + i * 4),
};

const widths = (mode: string, ...mhz: number[]) => mhz.map((w) => `${mode}${w}`);

/** Channel widths the standards allow in each band. */
export const HTMODES: Record<string, string[]> = {
	'2g': [...widths('HT', 20, 40), ...widths('HE', 20, 40), ...widths('EHT', 20, 40)],
	'5g': [
		...widths('HT', 20, 40),
		...widths('VHT', 20, 40, 80, 160),
		...widths('HE', 20, 40, 80, 160),
		...widths('EHT', 20, 40, 80, 160),
	],
	'6g': [...widths('HE', 20, 40, 80, 160), ...widths('EHT', 20, 40, 80, 160, 320)],
};

const ENCRYPTIONS = [
	'none',
	'psk',
	'psk2',
	'psk-mixed',
	'sae',
	'sae-mixed',
	'owe',
	'wpa2',
	'wpa3',
	'unsupported',
];

/** "psk2+ccmp" → "WPA2-PSK (CCMP)"; values without a name are shown as they are. */
export function encryptionLabel(value: unknown): string {
	const [mode = '', ...ciphers] = String(value || 'none').split('+');
	if (!ENCRYPTIONS.includes(mode)) return String(value);
	const name = t(`wireless.enc.${mode}`);
	return ciphers.length ? `${name} (${ciphers.join(', ').toUpperCase()})` : name;
}

export const needsKey = (encryption: unknown) => /^(psk|sae)/.test(String(encryption ?? 'none'));

/** An SSID has up to 32 bytes: fewer characters with accents, CJK or emoji. */
export function ssidError(ssid: string): string | null {
	const bytes = new TextEncoder().encode(ssid).length;
	return bytes < 1 || bytes > 32 ? 'wireless.ssid_invalid' : null;
}

/** A passphrase of 8–63 characters, or the 64 hex digits of a WPA key. */
export function keyError(key: string): string | null {
	const bytes = new TextEncoder().encode(key).length;
	return (bytes >= 8 && bytes <= 63) || /^[0-9A-Fa-f]{64}$/.test(key)
		? null
		: 'wireless.key_invalid';
}

export const countryError = (v: string) =>
	/^[A-Z]{2}$/.test(v) ? null : 'wireless.country_invalid';
