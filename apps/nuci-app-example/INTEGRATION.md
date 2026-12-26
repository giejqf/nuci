<!-- SPDX-License-Identifier: Apache-2.0 -->

# The example app

A small app to copy from. It has no service: its settings live in
`/etc/config/nuci_example` and do nothing. `docs/app-sdk.md` explains the parts.

| File | Shows |
|------|-------|
| `manifest.json` | Menu entry and the ACL group a user needs |
| `src/index.ts` | Registering the page with its CSS and translations |
| `src/Example.svelte` | Page frame: read-only notice, errors, tabs |
| `src/Settings.svelte` | Fields bound to uci options, an own validator, a file as input |
| `src/Devices.svelte` | A list of uci sections with dialogs, and asking before a removal |
| `src/Router.svelte` | Polling an own ubus object, figures, a table, a call with an error |
| `src/api.ts` | Types of the calls |
| `src/en.json`, `src/locales/` | English texts and their translations |
| `rpcd/ucode/nuci-example.uc` | The ubus object and its arguments |
| `rpcd/lib/nuci/app/example.uc` | Its logic, testable without a router |
| `rpcd/acl.d/nuci-app-example.json` | The least access the page needs |
| `rpcd/test/`, `src/*.test.ts` | Host tests |
| `root/` | Files installed as they are, here the default configuration |
| `feed/nuci-app-example/Makefile` | The OpenWrt package |

Things to keep in mind:

- **Validate on the router.** The page checks input for the user's sake; anybody
  with a session can call the ubus object. Give every regular expression in
  ucode the `s` flag, or `^` and `$` match at each line.
- **Name what a method returns.** `devices` picks options one by one, so the
  password never leaves through it. Whoever may read the uci configuration
  can still read the password: masking a field does not encrypt it.
- **Do not wait in rpcd.** It serves one call at a time. Slow work runs as a job
  (`nuci.job`); see `apps/nuci-app-xinetd`, which also controls a service.
