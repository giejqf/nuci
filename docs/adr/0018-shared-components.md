<!-- SPDX-License-Identifier: Apache-2.0 -->

# ADR-0018: Shared components, scoped app styles and drift checks

Status: accepted, 2026-12-24.

## Context

103 apps bundle `@nuci/ui` but were free to write their own markup. A count
over all apps found 43 class combinations for buttons, 27 for badges, 12 for
alerts and 5 for tables. 30 apps repeated the page title that the host already
shows. Each app also shipped DaisyUI's component CSS, injected after the
host's. An app rule such as `.p-4` then beat the host's responsive `sm:p-6`
and moved the host's own layout, also after the user had left the app.
Package versions drifted the same way: seven apps had a manifest version older
than their package.

## Decision

**Components.** `@nuci/ui` owns every control: `Button`, `Badge`, `Alert`,
`Loading`, `Output`, `TextArea`, `FileField`, `ServiceControls` and the `Fields`
grid join the existing fields, tables and dialogs. Pages compose them and
use utilities for layout only. A page has no title of its own; the host
renders it.

**Styles.** The host ships all DaisyUI component CSS. An app ships plain
utilities, limited to its own root element (`:where([data-app])`, no added
specificity), and removes them when it is unmounted. An app therefore needs a
host that has these styles and the `ui.*` texts: `feed/nuci-app.mk` sets the
minimum `nuci-base` version.

**Checks.** `pnpm lint` fails on drift:

| Check | Fails on |
|-------|----------|
| `nuci/no-raw-elements` | `<button>`, inputs, tables, `<pre>`, `<h1>`, `<style>` in a page |
| `nuci/no-component-classes` | DaisyUI component classes, fixed palette colours |
| `nuci/icon-size` | icons sized by class or outside 14, 16, 18, 28 px |
| `nuci/fields-grid` | form fields in a hand-made grid instead of `<Fields>` |
| `svelte/no-inline-styles`, `no-alert`, `no-restricted-globals` | inline styles, browser dialogs, direct network access |
| `tools/i18n-extract.mjs` | texts that no page uses, in the core and in the apps |
| `tools/check-versions.mjs` | app versions or ids that differ between feed, manifest and `package.json`; a minimum core version this checkout does not build; live files naming another OpenWrt release than `tools/openwrt-version` |

An exception is an inline `eslint-disable-next-line` with a reason, for things
no component can do (SVG maps, terminals). The rules do not apply to the shell,
which draws the frame around the pages.

## Consequences

- A change to a control is made once and reaches the core pages at once, the
  apps with their next build.
- Third-party apps that bring their own CSS keep working. Those that relied
  on `@nuci/app-kit` to bundle DaisyUI classes now get them from the host.
- Lint sees markup, not pixels. Overflow and alignment still need a look at
  the page in a browser.
