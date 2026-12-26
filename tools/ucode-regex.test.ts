// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { addFlag, regexLiterals, regexpCalls, slowLiterals } from './ucode-regex.mjs';

const bodies = (src: string) => regexLiterals(src).map((r) => r.body + r.flags);

describe('ucode-regex', () => {
	it('tells regex literals from divisions, strings and comments', () => {
		expect(bodies('let a = b / c / d, e = f(1) / 2 / g[0] / 3;')).toEqual([]);
		expect(bodies(`let a = '/x/', b = "/y\\"/"; // match(z, /c/)\n/* /d/ */`)).toEqual([]);
		expect(bodies('match(a, /^[0-9]+$/); return /x/i;')).toEqual(['/^[0-9]+$/', '/x/i']);
		expect(bodies('x.in / 2 / 3')).toEqual([]);
	});

	it('knows where a literal ends', () => {
		expect(bodies('split(p, /[/]+/); match(p, /a\\/b/s)')).toEqual(['/[/]+/', '/a\\/b/s']);
		expect(bodies('match(p, /[^]/]/)')).toEqual(['/[^]/]/']);
		expect(() => regexLiterals('match(p, /abc\n)')).toThrow('line 1');
	});

	it('looks inside template strings and uhttpd handlers', () => {
		expect(bodies('let a = `/no/ ${ replace(b, /x/g, { a: 1 }) } /no/`, c = /y/;')).toEqual([
			'/x/g',
			'/y/',
		]);
		expect(bodies('<a href="/no/">\n{% match(a, /x/) %}\n/no/')).toEqual(['/x/']);
	});

	it('reads the flags of regexp() calls', () => {
		const src =
			"let a = regexp('^x$'), b = regexp(`^(${f(1, 'q')})$`, 's');\nmatch(l, regexp(c, 'is'));\nx(regexp(`a, 's'`));";
		expect(regexpCalls(src)).toEqual([
			{ flags: '', line: 1 },
			{ flags: 's', line: 1 },
			{ flags: 'is', line: 2 },
			{ flags: '', line: 3 },
		]);
	});

	it('finds large repeat counts that are compiled on every call', () => {
		const slow = (src: string) => slowLiterals(src).map((r) => r.line);
		expect(slow('const A = /^[a-z]{1,64}$/s;\nconst B =\n\t/^x{32}$/s;')).toEqual([]);
		expect(slow('const R = {\n\ta: /x{1,64}/s,\n\n\tb: /y{64}/s,\n};')).toEqual([]);
		expect(slow('const f = (v) => match(v, /x{0,63}/s);')).toEqual([1]);
		expect(slow('const A = 1;\nfunction f(v) {\n\treturn match(v, /x{10,}/s);\n}')).toEqual([
			3,
		]);
		expect(
			slow('function f(v) {\n\tconst a = /x{12}/s;\n\treturn /^x{1,9}\\{20}$/s;\n}'),
		).toEqual([2]);
	});

	it('adds the flag where it is missing and nowhere else', () => {
		const src = '#!/usr/bin/ucode\nmatch(a, /x/) && replace(b, /y/g, "/z/") || /w/s;\n';
		const out = addFlag(src);
		expect(out).toBe('#!/usr/bin/ucode\nmatch(a, /x/s) && replace(b, /y/gs, "/z/") || /w/s;\n');
		expect(addFlag(out)).toBe(out);
	});
});
