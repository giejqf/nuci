// SPDX-License-Identifier: Apache-2.0
//
// Rules for /etc/config/qos values, as /usr/lib/qos/generate.sh reads them.
// It pastes rule options into shell commands, so nothing unusual may pass.

/** Bandwidth in kbit/s; 0 would divide by zero in tcrules.awk. */
export const speed = (v: string): string | null =>
	v === '' || /^[1-9][0-9]{0,8}$/.test(v) ? null : 'qos.err_speed';

/** "22,53,5000-6000": iptables multiport takes 15 ports, a range counts as two. */
export function ports(v: string): string | null {
	if (v === '') return null;
	let used = 0;
	for (const item of v.split(',')) {
		const m = /^([0-9]{1,5})(?:-([0-9]{1,5}))?$/.exec(item);
		if (!m) return 'qos.err_ports';
		const from = Number(m[1]);
		const to = m[2] === undefined ? from : Number(m[2]);
		if (from < 1 || to > 65535 || from > to) return 'qos.err_ports';
		used += m[2] === undefined ? 1 : 2;
	}
	return used <= 15 ? null : 'qos.err_ports_many';
}

/** Port matches need TCP or UDP; the generator drops the whole rule otherwise. */
export const portsFor =
	(proto: string) =>
	(v: string): string | null =>
		v !== '' && !['', 'tcp', 'udp'].includes(proto.toLowerCase())
			? 'qos.err_ports_proto'
			: ports(v);

/** Bytes a connection has transferred: "100000" (or more) or "0-100000". */
export function connbytes(v: string): string | null {
	if (v === '') return null;
	const m = /^([0-9]{1,15})(?:-([0-9]{1,15}))?$/.exec(v);
	if (!m || (m[2] !== undefined && Number(m[1]) > Number(m[2]))) return 'qos.err_bytes';
	return null;
}

/** The comment ends up between single quotes in a shell script. */
export const comment = (v: string): string | null =>
	/^[^'\\\p{Cc}]{0,200}$/u.test(v) ? null : 'qos.err_comment';
