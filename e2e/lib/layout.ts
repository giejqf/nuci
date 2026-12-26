// SPDX-License-Identifier: Apache-2.0
// Geometry checks for a rendered page (ADR-0018): what lint cannot see. Returns
// one line per problem: content beyond the viewport or its card, cut or squeezed
// text, controls that do not line up or cover each other, raw i18n keys.

import { globSync, readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const WIDTHS = [320, 768, 1440] as const;

const root = new URL('../../', import.meta.url).pathname;
/** What catalog keys begin with, such as "network.interfaces": tells a key from a host name. */
const KEY_GROUPS = [
	...new Set(
		['packages/i18n/en.json', ...globSync('apps/*/src/en.json', { cwd: root })]
			.flatMap((file) => Object.keys(JSON.parse(readFileSync(root + file, 'utf8'))))
			.map((key) => key.split('.').slice(0, -1).slice(0, 2).join('.')),
	),
];

/** Runs in the page, so it must not refer to anything outside itself. */
function audit({ selector, groups }: { selector: string; groups: string[] }): string[] {
	const group = (key: string) => key.split('.').slice(0, -1).slice(0, 2).join('.');
	const root = document.querySelector(selector);
	if (!root) return [`no ${selector}`];
	const issues = new Set<string>();
	const vw = document.documentElement.clientWidth;
	const box = (el: Element) => el.getBoundingClientRect();
	const add = (kind: string, el: Element, detail = '') => {
		const id = el.closest('[data-testid]')?.getAttribute('data-testid');
		const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
		issues.add(
			`${kind}: <${el.tagName.toLowerCase()}>${id ? ` in [${id}]` : ''} "${text.replace(/\s+/g, ' ').slice(0, 50)}" ${detail}`.trim(),
		);
	};
	const visible = (el: Element) => {
		const s = getComputedStyle(el);
		return box(el).width > 0 && box(el).height > 0 && s.visibility !== 'hidden';
	};
	const clipping = (el: Element) => {
		for (let p = el.parentElement; p; p = p.parentElement)
			if (getComputedStyle(p).overflowX !== 'visible') return p;
		return null;
	};

	const wider = document.documentElement.scrollWidth - vw;
	if (wider > 0) issues.add(`page: ${wider}px wider than the viewport`);
	if (selector === 'main' && root.querySelectorAll('h1').length !== 1)
		issues.add(`page: ${root.querySelectorAll('h1').length} h1 headings`);

	const all = [...root.querySelectorAll('*')].filter(
		(el) => visible(el) && !el.closest('.sr-only') && !el.parentElement?.closest('svg'),
	);
	for (const el of all) {
		const r = box(el);
		const s = getComputedStyle(el);
		const clip = clipping(el);
		if (!clip && (r.right > vw + 1 || r.left < -1)) add('outside the viewport', el);
		const card = el.parentElement?.closest('.card, .modal-box');
		if (card && !(clip && card.contains(clip)) && r.right > box(card).right + 1)
			add('outside its card', el);
		if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1)
			if (!el.closest('[title]')) add('cut without a title', el);
		if (el.matches('.btn') && el.scrollWidth > el.clientWidth + 1) add('button overflows', el);

		// Only the element's own text: nested blocks have lines of their own.
		const nodes = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE);
		const own = nodes
			.map((n) => n.textContent?.trim())
			.join(' ')
			.trim();
		if (own.length <= 6) continue;
		const rects = nodes.flatMap((n) => {
			const range = document.createRange();
			range.selectNodeContents(n);
			return [...range.getClientRects()];
		});
		const lines = new Set(rects.map((q) => Math.round(q.top))).size;
		if (lines >= 4 && own.length / lines < 6) add('squeezed text', el, `${lines} lines`);
		if (el.matches('button, .badge') && lines > 2) add('wraps', el, `${lines} lines`);
		if (/^[a-z][\w-]*(\.[\w-]+){2,}$/.test(own) && groups.includes(group(own)))
			add('raw key', el);
	}

	// Controls next to each other share one height and one line.
	const spread = (n: number[]) => Math.max(...n) - Math.min(...n);
	for (const row of all) {
		const s = getComputedStyle(row);
		if (s.display !== 'flex' || s.flexDirection !== 'row') continue;
		const lines: DOMRect[][] = [];
		for (const kid of row.children)
			if (kid.matches('.btn, .input, .select') && visible(kid)) {
				const r = box(kid);
				// Wrapped controls start a new line: below everything before them.
				const last = lines.at(-1);
				if (last && last.some((p) => r.top < p.bottom - 2)) last.push(r);
				else lines.push([r]);
			}
		for (const line of lines)
			if (spread(line.map((r) => r.height)) > 2 || spread(line.map((r) => r.top)) > 2)
				add('uneven controls', row, line.map((r) => Math.round(r.height)).join('/'));
	}

	const controls = all.filter((el) => el.matches('button, a[href], input, select, textarea'));
	controls.forEach((a, i) => {
		for (const b of controls.slice(i + 1, i + 25)) {
			if (a.contains(b) || b.contains(a)) continue;
			const [p, q] = [box(a), box(b)];
			const x = Math.min(p.right, q.right) - Math.max(p.left, q.left);
			const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
			if (x > 2 && y > 2) add('covers the next control', a);
		}
	});
	return [...issues];
}

/** Problems of the current page (or of the open dialog) at its current size. */
export async function layoutIssues(page: Page): Promise<string[]> {
	const dialog = await page.locator('dialog[open] .modal-box').count();
	return page.evaluate(audit, {
		selector: dialog ? 'dialog[open] .modal-box' : 'main',
		groups: KEY_GROUPS,
	});
}

/** Run `check` on every tab of a loaded page, or once if it has none; ends on the first tab. */
export async function eachTab(page: Page, check: (tab: string) => Promise<void>): Promise<void> {
	await expect(page.locator('main h1').first()).toBeVisible();
	await expect(page.locator('main .loading')).toHaveCount(0);
	const tabs = page.locator('main [role=tab]');
	const count = await tabs.count();
	const select = async (i: number) => {
		await tabs.nth(i).click();
		await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
		await expect(page.locator('main .loading')).toHaveCount(0);
	};
	if (!count) return check('');
	for (let i = 0; i < count; i++) {
		await select(i);
		await check(await tabs.nth(i).innerText());
	}
	if (count > 1) await select(0);
}

/** Check a loaded page and each of its tabs, which must not open with an error. Keys name the page, width and tab. */
export async function checkLayout(page: Page, name: string): Promise<Record<string, string[]>> {
	const found: Record<string, string[]> = {};
	const width = page.viewportSize()?.width;
	await eachTab(page, async (tab) => {
		const issues = await layoutIssues(page);
		for (const text of await page.locator('main .alert-error:visible').allInnerTexts())
			issues.push(`opens with an error: ${text}`);
		if (issues.length) found[`${name} at ${width}px${tab && ` / ${tab}`}`] = issues;
	});
	return found;
}
