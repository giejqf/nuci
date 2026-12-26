// SPDX-License-Identifier: Apache-2.0
//
// Every regex in ucode carries the `s` flag: /…/s and regexp('…', 's').
//
//   node tools/ucode-regex.mjs --check|--write [FILE...]
//
// Without `s`, ucode matches line by line: `^` and `$` also match at a newline
// inside the text, so a validator like /^[a-z]+$/ accepts "ok\nanything". With
// `s` they match only at the ends, and `.` and `[^x]` match newlines too.
// Older ucode had the flag the other way round: see the libucode dependency in
// feed/rpcd-mod-nuci/Makefile.
//
// Large repeat counts belong into a module-level constant, or better a length
// check: ucode compiles a literal each time the line runs, and the C library
// expands the count. /^[a-z]{1,64}$/s blocks rpcd, which has one thread, for
// 50 ms per call on a fast router; length(v) <= 64 with /^[a-z]+$/s does not.
//
// Without FILE it looks at all .uc files of the repository and at the scripts
// that start with a ucode shebang.

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A slash after one of these starts a regex, otherwise it divides.
const BEFORE_REGEX = /[-(,=:[!&|?{};+*%<>~^]$|(?:^|[^\w$.])(?:return|case|in|typeof|else|delete)$/;

/** The regex literals of ucode source text, as { start, end, body, flags, line }. */
export const regexLiterals = (src) => scan(src).literals;

/** The calls of regexp() in ucode source text, as { flags, line }. */
export const regexpCalls = (src) => scan(src).calls;

/** Handlers for uhttpd are templates: only what is inside {% %} is code there. */
function scan(src) {
	const template = /^\{%/m.test(src);
	const found = [];
	const calls = [];
	const parens = []; // what each open parenthesis belongs to
	const nesting = []; // open braces inside each `${ }` we are in
	const lineAt = (i) => src.slice(0, i).split('\n').length;
	let code = !template;
	let before = ''; // the last token, to tell a regex from a division
	let i = src.startsWith('#!') ? src.indexOf('\n') : 0;

	/** Index after the quoted text that starts at `from`. */
	function skipQuoted(from, quote) {
		let j = from + 1;
		while (j < src.length && src[j] !== quote) j += src[j] === '\\' ? 2 : 1;
		return j + 1;
	}

	/** Index after the template text that starts after `from`: at its end or at `${`. */
	function skipTemplateText(from) {
		for (let j = from + 1; j < src.length; j++) {
			if (src[j] === '\\') j++;
			else if (src[j] === '`') {
				before = '`';
				return j + 1;
			} else if (src.startsWith('${', j)) {
				nesting.push(0);
				before = '{';
				return j + 2;
			}
		}
		return src.length;
	}

	/** Index of the slash that ends the regex starting at `from`. */
	function regexEnd(from) {
		let inClass = false;
		for (let j = from + 1; j < src.length && src[j] !== '\n'; j++) {
			if (src[j] === '\\') j++;
			else if (inClass) inClass = src[j] !== ']';
			else if (src[j] === '[') {
				inClass = true;
				if (src[j + 1] === '^') j++;
				if (src[j + 1] === ']') j++; // a bracket right at the start is literal
			} else if (src[j] === '/') return j;
		}
		throw new Error(`line ${lineAt(from)}: regex without an end`);
	}

	while (i < src.length) {
		if (!code) {
			const open = src.indexOf('{%', i);
			if (open < 0) break;
			i = open + 2;
			code = true;
			before = '';
			continue;
		}
		const c = src[i];
		if (template && src.startsWith('%}', i)) {
			code = false;
			i += 2;
		} else if (src.startsWith('//', i)) {
			const end = src.indexOf('\n', i);
			i = end < 0 ? src.length : end;
		} else if (src.startsWith('/*', i)) {
			const end = src.indexOf('*/', i + 2);
			i = end < 0 ? src.length : end + 2;
		} else if (/\s/.test(c)) {
			i++;
		} else if (c === "'" || c === '"') {
			const end = skipQuoted(i, c);
			const call = parens.at(-1);
			if (call?.regexp && call.comma) call.flags = src.slice(i + 1, end - 1);
			i = end;
			before = c;
		} else if (c === '`') {
			i = skipTemplateText(i);
		} else if (c === '}' && nesting.at(-1) === 0) {
			nesting.pop();
			i = skipTemplateText(i);
		} else if (c === '/' && (before === '' || BEFORE_REGEX.test(before))) {
			const slash = regexEnd(i);
			const flags = /^[gis]*/.exec(src.slice(slash + 1))[0];
			const end = slash + 1 + flags.length;
			found.push({ start: i, end, body: src.slice(i, slash + 1), flags, line: lineAt(i) });
			i = end;
			before = ')';
		} else {
			if (c === '(') parens.push({ regexp: before === 'regexp', line: lineAt(i), flags: '' });
			else if (c === ',' && parens.length) parens.at(-1).comma = true;
			else if (c === ')') {
				const call = parens.pop();
				if (call?.regexp) calls.push({ flags: call.flags, line: call.line });
			}
			if (nesting.length && c === '{') nesting[nesting.length - 1]++;
			if (nesting.length && c === '}') nesting[nesting.length - 1]--;
			const word = /^[\w$]+/.exec(src.slice(i, i + 256))?.[0] ?? c;
			before = (before.endsWith('.') ? '.' : '') + word;
			i += word.length;
		}
	}
	return { literals: found, calls };
}

/** Literals with a repeat count of 10 or more that are compiled on every call. */
export function slowLiterals(src) {
	return regexLiterals(src).filter((r) => {
		const counts = [...r.body.matchAll(/(?<!\\)\{(\d+)(?:,(\d*))?\}/g)];
		if (!counts.some(([, min, max]) => Number(max || min) >= 10)) return false;
		// The statement it stands in begins with the last line that is not indented.
		let start = src.lastIndexOf('\n', r.start - 1) + 1;
		while (start > 0 && /[\s})\]]/.test(src[start]))
			start = src.lastIndexOf('\n', start - 2) + 1;
		const statement = src.slice(start, r.start);
		return !statement.startsWith('const ') || /=>|\bfunction\b/.test(statement);
	});
}

/** `src` with the `s` flag on every regex literal. */
export function addFlag(src) {
	for (const r of regexLiterals(src).reverse())
		if (!r.flags.includes('s')) src = `${src.slice(0, r.end)}s${src.slice(r.end)}`;
	return src;
}

function repositoryFiles(root) {
	const all = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
		cwd: root,
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
	});
	return all
		.split('\0')
		.filter((f) => f && statSync(join(root, f), { throwIfNoEntry: false })?.isFile())
		.filter(
			(f) =>
				f.endsWith('.uc') ||
				(/(^|\/)(root|files|libexec)\//.test(f) &&
					/^#!.*\bucode\b/.test(readFileSync(join(root, f), 'latin1').slice(0, 80))),
		)
		.map((f) => join(root, f));
}

function main([mode, ...files]) {
	if (mode !== '--check' && mode !== '--write') {
		console.error('usage: node tools/ucode-regex.mjs --check|--write [FILE...]');
		return 2;
	}
	const root = join(dirname(fileURLToPath(import.meta.url)), '..');
	let bad = 0;
	for (const file of files.length ? files : repositoryFiles(root)) {
		const src = readFileSync(file, 'utf8');
		try {
			const missing = regexLiterals(src).filter((r) => !r.flags.includes('s'));
			if (mode === '--write') {
				if (missing.length) writeFileSync(file, addFlag(src));
				continue;
			}
			for (const r of missing) console.error(`${file}:${r.line}: ${r.body}${r.flags}`);
			const calls = regexpCalls(src).filter((r) => !r.flags.includes('s'));
			for (const r of calls)
				console.error(`${file}:${r.line}: regexp() without 's' as its second argument`);
			const slow = slowLiterals(src);
			for (const r of slow)
				console.error(
					`${file}:${r.line}: ${r.body}: large repeat count, check length() or use a module-level const`,
				);
			bad += missing.length + calls.length + slow.length;
		} catch (e) {
			console.error(`${file}: ${e.message}`);
			bad++;
		}
	}
	if (bad)
		console.error(
			`${bad} regex problem(s): node tools/ucode-regex.mjs --write adds the flag to literals`,
		);
	return bad ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
	process.exitCode = main(process.argv.slice(2));
