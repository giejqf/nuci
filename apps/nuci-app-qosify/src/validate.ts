// SPDX-License-Identifier: Apache-2.0
import { t } from '@nuci/i18n';

/** Names that qosify knows for DSCP values. */
export const CODEPOINTS = [
	...['CS0', 'CS1', 'CS2', 'CS3', 'CS4', 'CS5', 'CS6', 'CS7'],
	...['AF11', 'AF12', 'AF13', 'AF21', 'AF22', 'AF23', 'AF31', 'AF32', 'AF33'],
	...['AF41', 'AF42', 'AF43', 'EF', 'VA', 'LE', 'DF'],
];

/** A tc rate with its unit: a bare "100" would mean 100 bit/s. */
export const bandwidth = (v: string) =>
	v === '' || (/^\d{1,7}(\.\d{1,3})?[kmg]bit$/i.test(v) && parseFloat(v) > 0)
		? null
		: 'qosify.err_bandwidth';

/** qosify puts these into a shell command line, so only plain words get through. */
export const cakeOptions = (v: string) =>
	/^[a-z0-9][a-z0-9 .-]*$/i.test(v) || v === '' ? null : 'qosify.err_options';

export const device = (v: string) =>
	/^[A-Za-z0-9_][A-Za-z0-9_.@-]{0,14}$/.test(v) || v === '' ? null : 'qosify.err_device';

export const ruleFile = (v: string) =>
	/^\/[A-Za-z0-9_./*-]+$/.test(v) && !v.split('/').includes('..') ? null : 'qosify.err_path';

const MATCH =
	/^((tcp|udp):\d{1,5}(-\d{1,5})?|dns(_[qc])?:\S+|\d{1,3}(\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:.]*)$/i;

/** The first line of a rules file that qosify would skip, as text; null when all are fine. */
export function rules(classes: string[]) {
	const known = new Set([...classes, ...CODEPOINTS]);
	return (text: string): string | null => {
		for (const [i, raw] of text.split('\n').entries()) {
			const line = raw.replace(/#.*$/, '').trim();
			if (line === '') continue;
			const [match, target = '', ...rest] = line.split(/\s+/);
			if (!MATCH.test(match!) || target === '' || rest.length > 0)
				return t('qosify.err_rule', { line: i + 1 });
			const name = target.replace(/^\+/, '');
			if (!known.has(name) && !/^(0x[0-9a-f]{1,2}|\d{1,2})$/i.test(name))
				return t('qosify.err_rule_class', { line: i + 1, name });
		}
		return null;
	};
}
