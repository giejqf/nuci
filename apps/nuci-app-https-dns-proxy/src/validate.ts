// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

/** The init script puts the URL on a command line, so no white space. */
export const httpsUrl: Validator = (v) =>
	v === '' || /^https:\/\/[^\s/?#]+\S*$/.test(v) ? null : 'doh.url_invalid';

/** One bootstrap server as https-dns-proxy -b takes it: ADDR, IPV4:PORT or [IPV6]:PORT. */
function bootstrapServer(v: string): boolean {
	const m = /^\[(.+)\]:(\d+)$/.exec(v) ?? /^([\d.]+):(\d+)$/.exec(v);
	const [addr, port] = m ? [m[1]!, m[2]!] : [v, '53'];
	return addr !== '' && !validators.ipaddr(addr) && !validators.port(port);
}
export const bootstrapList: Validator = (v) =>
	v === '' || v.split(',').every((a) => bootstrapServer(a.trim()))
		? null
		: 'doh.bootstrap_invalid';

export const absolutePath: Validator = (v) =>
	v === '' || /^\/\S+$/.test(v) ? null : 'doh.path_invalid';
