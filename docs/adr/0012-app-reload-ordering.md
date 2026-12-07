# ADR-0012: Wait for application reload completion

Status: accepted (2026-11-11)

## Context

During real CoovaChilli removal/reinstallation, the app manifest and all plugin
files were installed, but its RPC object remained absent. Other NuCI objects
worked and rpcd retained only 189 descriptors; the descriptor leak addressed by
ADR-0010 was not recurring. A later reload registered the missing object.

The native init's reload sends SIGHUP and returns immediately. Removal followed
by installation can overlap rpcd's self-exec and plugin discovery. A package
hook completing is therefore not evidence that its objects have been registered.

## Decision

rpcd-mod-nuci 0.5.0-r5 ships `/usr/libexec/nuci/reload`. Without arguments it
first waits for an existing `nuci.apps list` call to complete, captures that
object's registration ID, sends the native reload, and polls for a different
registration plus a successful `nuci.apps list`. A callable object means rpcd
has entered its main loop after plugin loading. The helper has bounded CLI
timeouts and retries, and reports failure to the package hook.

`--wait` only waits for readiness. The core package uses it after its existing
clean restart. Newly built app package install/removal hooks use the synchronous
reload helper and require core r5. They continue using SIGHUP, preserving sessions
and saved UCI deltas; no app hook restarts rpcd. The SDK/public manifest API and
ACLs are unchanged.

## Consequences

Package scripts take a short additional wait and cannot silently overlap plugin
discovery during rapid removal/reinstallation. A failed reload becomes a visible
package-script failure. Existing published app APKs retain their old hooks until
rebuilt; the new constraint applies to newly built packages. Core installation
still invalidates old sessions because it performs the already documented clean
restart. Verification uses actual APK removal/reinstallation and the existing
session/delta reload regression on the target.
