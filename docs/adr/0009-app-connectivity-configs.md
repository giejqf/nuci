# ADR-0009: Apps declare configuration that affects connectivity

Status: accepted (2026-11-10)

## Context

The host uses a longer connectivity-probe settle window for network and firewall
changes. Standalone apps can change routing or filtering through their own UCI
configs. Adding every app config to a core list would require a core release
for each new app and leave third-party apps without the same protection.

## Decision

SDK 0.5.0 adds optional manifest `connectivityConfigs`: an array of at most 32
UCI config names. The rpcd manifest reader and browser parser both reject a
manifest with malformed declarations; names are bounded and exclude paths.
Duplicates are normalized. Old manifests retain their existing shape.

Before importing an authorized app entry, the host records its declarations in
the host's UCI store. Apply snapshots the union of these declarations and the
core's existing connectivity configs, selecting the existing ten-second settle
window when a changed config is in that union. Apps still use host staging and
the same rollback/probe/confirm protocol. No new daemon or app-side apply API
is introduced. Metadata cannot reduce the core's protection or grant UCI access.

BCP38 is the first consumer. Babeld remains in the core list for compatibility
with its already-tested package. Packages using declarations require
`nuci-base >= 0.5.0-r3` and `rpcd-mod-nuci >= 0.5.0-r2`; the versioned app package
dependency field enforces this at installation.

## Consequences

Future firewall and routing apps can declare their own configs without editing
core code. Explicit `ApplyOptions.settleMs` remains a host/testing override.
Ordinary apps retain the two-second settle window unless they declare a config.
Coverage includes both manifest parsers, apply timing with a non-core config,
and an installed BCP38 browser round trip that uses the declaration.
