// SPDX-License-Identifier: Apache-2.0
//
// ESLint rules that keep NuCI pages and apps on the shared components of
// @nuci/ui (ADR-0018). Before them, 100 apps had grown 43 kinds of button,
// 27 of badge and 5 of table. They look at Svelte templates only.
//
// A page that really needs a raw element says why:
//   <!-- eslint-disable-next-line nuci/no-raw-elements -- canvas for the graph -->

const ELEMENTS = {
	button: '<Button>',
	input: '<TextField>, <Toggle>, <ListField> or <FileField>',
	select: '<Select>',
	textarea: '<TextArea>',
	table: '<DataTable> or <SectionList>',
	dialog: '<Modal>',
	details: '<Tabs> or a <Section>',
	fieldset: '<Fields>',
	pre: '<Output> or <LogView>',
	progress: '<Meter>',
	meter: '<Meter>',
	h1: 'the page title: <Page title> in core, the registered title in an app',
	style: 'packages/ui/src/styles.css',
};

// DaisyUI component classes and what replaces them. Layout utilities stay free.
const CLASSES = [
	[/^btn(-|$)/, '<Button>'],
	[/^badge(-|$)/, '<Badge>'],
	[/^alert(-|$)/, '<Alert>'],
	[/^(input|textarea|label|fieldset)(-|$)/, '<TextField> or <TextArea>'],
	[/^select-(?!none|text|all|auto)|^select$/, '<Select>'],
	[/^(toggle|checkbox|radio|range)(-|$)/, '<Toggle> or <ListField>'],
	[/^file-input(-|$)/, '<FileField>'],
	[/^table(-(xs|sm|md|lg|xl|zebra|pin-rows|pin-cols))?$/, '<DataTable>'],
	[/^tabs?(-|$)/, '<Tabs>'],
	[/^modal(-|$)/, '<Modal>'],
	[/^card(-|$)/, '<Section>'],
	[/^loading(-|$)/, '<Loading>'],
	[/^progress(-|$)/, '<Meter>'],
	[/^(stats?|collapse|join|dropdown|toast|tooltip)(-|$)/, 'an @nuci/ui component'],
];

// Colours come from the theme, or a page breaks in one of the two modes.
const RAW_COLOUR =
	/^(bg|text|border|fill|stroke|ring|outline|divide|from|to|via|decoration|accent|caret)-(\[#|\[(rgb|hsl|oklch)|(white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(-\d+)?(\/|$))/;

const FIELDS = new Set(['TextField', 'Select', 'Toggle', 'DynamicList', 'ListField', 'FileField']);

const tagName = (node) => (node.type === 'SvelteElement' ? node.name?.name : undefined);
const isHtml = (node) => node.type === 'SvelteElement' && node.kind === 'html';
const attribute = (node, name) =>
	node.startTag.attributes.find((a) => a.type === 'SvelteAttribute' && a.key.name === name);

/** Every string literal inside an attribute value, including `{cond ? 'a' : 'b'}`. */
function strings(value) {
	const out = [];
	const walk = (n) => {
		if (!n || typeof n !== 'object') return;
		if (Array.isArray(n)) return n.forEach(walk);
		if (n.type === 'SvelteLiteral') out.push(n.value);
		else if (n.type === 'Literal' && typeof n.value === 'string') out.push(n.value);
		else if (n.type === 'TemplateElement') out.push(n.value.cooked ?? '');
		else if (n.type === 'BinaryExpression' || n.type === 'CallExpression') {
			// Comparisons and lookups: `state === 'loading'` is no class.
			if (n.type === 'BinaryExpression' && n.operator === '+')
				[n.left, n.right].forEach(walk);
		} else if (n.type === 'ConditionalExpression') [n.consequent, n.alternate].forEach(walk);
		else if (n.type === 'LogicalExpression') walk(n.right);
		else if (n.type === 'TemplateLiteral') [...n.quasis, ...n.expressions].forEach(walk);
		else if (n.type === 'ArrayExpression') n.elements.forEach(walk);
		else if (n.type === 'SvelteMustacheTag') walk(n.expression);
	};
	walk(value);
	return out;
}

/** Tokens of static and conditional classes of an element or component. */
function* classes(node) {
	for (const a of node.startTag.attributes) {
		if (a.type === 'SvelteAttribute' && a.key.name === 'class')
			for (const s of strings(a.value))
				for (const token of s.split(/\s+/).filter(Boolean)) yield [token, a];
		if (a.type === 'SvelteDirective' && a.kind === 'Class') yield [a.key.name.name, a];
	}
}
/** `sm:hover:btn-sm` -> `btn-sm` */
const bare = (token) =>
	token.replace(/^(?:[^\s:[\]]*(?:\[[^\]]*\])?[^\s:[\]]*:)+/, '').replace(/^!|!$/g, '');

const rule = (description, messages, create) => ({
	meta: { type: 'suggestion', docs: { description }, messages, schema: [] },
	create,
});

export default {
	rules: {
		'no-raw-elements': rule(
			'Use the @nuci/ui component instead of the raw HTML element',
			{ raw: 'Use {{use}} instead of <{{name}}>.' },
			(context) => ({
				SvelteElement(node) {
					const name = tagName(node);
					if (isHtml(node) && Object.hasOwn(ELEMENTS, name))
						context.report({
							node: node.startTag,
							messageId: 'raw',
							data: { name, use: ELEMENTS[name] },
						});
				},
				SvelteStyleElement(node) {
					context.report({
						node: node.startTag,
						messageId: 'raw',
						data: { name: 'style', use: ELEMENTS.style },
					});
				},
			}),
		),

		'no-component-classes': rule(
			'DaisyUI component classes and fixed colours belong in @nuci/ui',
			{
				component: '`{{token}}` is a component class: use {{use}}.',
				colour: '`{{token}}` ignores the theme: use a base-*, primary, success, warning, error or info colour.',
			},
			(context) => ({
				SvelteElement(node) {
					for (const [token, at] of classes(node)) {
						const name = bare(token);
						const hit = CLASSES.find(([re]) => re.test(name));
						if (hit)
							context.report({
								node: at,
								messageId: 'component',
								data: { token, use: hit[1] },
							});
						else if (RAW_COLOUR.test(name))
							context.report({ node: at, messageId: 'colour', data: { token } });
					}
				},
			}),
		),

		'icon-size': rule(
			'Lucide icons take their size from `size`: 14 in rows, 16 in buttons, 18 in messages',
			{
				class: 'Set the icon size with size={14 | 16 | 18}, not with `{{token}}`.',
				size: 'Icon size {{size}} is not on the scale (14, 16, 18, 28 for empty states).',
			},
			(context) => {
				const icons = new Set();
				return {
					ImportDeclaration(node) {
						if (node.source.value === '@lucide/svelte')
							for (const s of node.specifiers) icons.add(s.local.name);
					},
					SvelteElement(node) {
						if (node.kind !== 'component' || !icons.has(tagName(node))) return;
						for (const [token, at] of classes(node))
							if (/^(h|w|size)-/.test(bare(token)))
								context.report({ node: at, messageId: 'class', data: { token } });
						const size = attribute(node, 'size')?.value?.[0]?.expression?.value;
						if (typeof size === 'number' && ![14, 16, 18, 28].includes(size))
							context.report({
								node: node.startTag,
								messageId: 'size',
								data: { size },
							});
					},
				};
			},
		),

		'fields-grid': rule(
			'Form fields side by side go into <Fields>, which keeps their controls level',
			{ grid: 'Lay out form fields with <Fields> instead of a hand-made grid.' },
			(context) => ({
				SvelteElement(node) {
					if (!isHtml(node)) return;
					const grid = [...classes(node)].some(([token]) =>
						/^grid-cols-/.test(bare(token)),
					);
					if (!grid) return;
					const holdsField = (n) =>
						(n.type === 'SvelteElement' && FIELDS.has(tagName(n))) ||
						(/^Svelte(If|Each|Else|Key)Block/.test(n.type) &&
							[...(n.children ?? []), n.else].filter(Boolean).some(holdsField));
					if (node.children.some(holdsField))
						context.report({ node: node.startTag, messageId: 'grid' });
				},
			}),
		),
	},
};
