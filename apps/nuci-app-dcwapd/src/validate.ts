// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import schema from './fields.json';
export const fields = schema;
export const groups = ['general', 'channel-set', 'datachannel', 'filter', 'filter-set'];
export const protocols = ['*', 'any', 'any4', 'any6', 'tcp', 'tcp4', 'tcp6', 'udp', 'udp4', 'udp6'];
export const words = (v: unknown): string[] =>
	typeof v === 'string' ? v.trim().split(/\s+/).filter(Boolean) : [];
export const nameValid = (v: string) => /^[A-Za-z0-9_]{1,23}$/.test(v);
export const deviceValid = (v: string) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v);
export function ipValid(v: string): boolean {
	if (v === '*') return true;
	const six = v.startsWith('[') && v.endsWith(']');
	if (six) v = v.slice(1, -1);
	const [address, prefix, ...rest] = v.split('/'),
		range = address!.split('-');
	if (rest.length || range.length > 2 || (prefix !== undefined && range.length > 1)) return false;
	if (!range.every((x) => (six ? validators.ipv6(x) : validators.ipv4(x)) === null && !!x))
		return false;
	return prefix === undefined || (/^\d{1,3}$/.test(prefix) && +prefix <= (six ? 128 : 32));
}
export function validate(key: string, v: string): string | null {
	let ok = !/[\r\n\0]/.test(v) && v.length <= 1024;
	if (key === 'tmpdir') ok &&= /^\/tmp\/[A-Za-z0-9_-]{1,64}$/.test(v);
	else if (key === 'ssid')
		ok &&= new TextEncoder().encode(v).length > 0 && new TextEncoder().encode(v).length <= 32;
	else if (key === 'bridge') ok &&= deviceValid(v);
	else if (['data_channels', 'filters', 'interfaces'].includes(key)) {
		const list = words(v);
		ok &&=
			list.length <= (key === 'interfaces' ? 64 : 10) &&
			list.every(key === 'interfaces' ? deviceValid : nameValid);
	} else if (key === 'mac') ok &&= v === '*' || /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(v);
	else if (key === 'packet_size') ok &&= v === '*' || (/^\d{1,5}$/.test(v) && +v <= 65535);
	else if (key === 'source_ip') ok &&= ipValid(v);
	else if (key === 'source_port' || key === 'dest_port') {
		const p = v.split('-');
		ok &&=
			v === '*' ||
			(p.length <= 2 &&
				p.every((x) => /^\d{1,5}$/.test(x) && +x <= 65535) &&
				(p.length === 1 || +p[0]! <= +p[1]!));
	} else if (key === 'protocol') ok &&= protocols.includes(v);
	return ok ? null : 'dcwapd.invalid';
}
