// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { encryptionLabel, keyError, ssidError } from './wifi';

describe('wireless settings', () => {
	it('counts the bytes of an SSID, as hostapd does', () => {
		expect(ssidError('a'.repeat(32))).toBeNull();
		expect(ssidError('Heimnetz ☕️ 公司访客')).toBeNull();
		expect(ssidError('OpenWrt Home 5G ☕️ 公司访客网络')).toBe('wireless.ssid_invalid');
		expect(ssidError('')).toBe('wireless.ssid_invalid');
	});

	it('takes passphrases and raw keys', () => {
		expect(keyError('12345678')).toBeNull();
		expect(keyError('0123456789abcdef'.repeat(4))).toBeNull();
		expect(keyError('x'.repeat(64))).toBe('wireless.key_invalid');
		expect(keyError('short')).toBe('wireless.key_invalid');
	});

	it('names every encryption', () => {
		expect(encryptionLabel(undefined)).toBe(encryptionLabel('none'));
		expect(encryptionLabel('psk2+ccmp')).toBe('WPA2-PSK (CCMP)');
		expect(encryptionLabel('wep-open')).toBe('wep-open');
	});
});
