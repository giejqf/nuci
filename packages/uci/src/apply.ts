// SPDX-License-Identifier: Apache-2.0
//
// The apply protocol (ADR-0002): save → uci apply {rollback, timeout} →
// hold-off → probe connectivity → uci confirm. Without a confirm the router
// restores the previous configuration when the timeout expires.

import { RpcError } from '@nuci/rpc';
import type { UciModel } from './model';

export type ApplyPhase =
	'idle' | 'saving' | 'applying' | 'confirming' | 'confirmed' | 'rolled-back' | 'failed';

export interface ApplyState {
	phase: ApplyPhase;
	/** Seconds until the router rolls back (while confirming). */
	remaining?: number;
	/** The router refused because another session's change awaits its confirm. */
	busy?: boolean;
	error?: unknown;
}

export interface ApplyOptions {
	/** Arm the rollback timer (default true). `false` = "apply unchecked". */
	rollback?: boolean;
	/** Rollback timeout in seconds (default 90, clamped to [30, 600]). */
	timeout?: number;
	/** Wait before the first probe so reloads have started (default 5000 ms). */
	holdoffMs?: number;
	/** Delay between probes (default 1000 ms). */
	probeIntervalMs?: number;
	/**
	 * How long the probe must keep succeeding before we confirm. Any failure
	 * restarts the window. Default: 10 s when network/wireless/firewall/dhcp
	 * or uhttpd/babeld changed (their reload can take seconds to start), else 2 s.
	 */
	settleMs?: number;
	/** App-declared configs whose reload may change connectivity (ADR-0009). */
	connectivityConfigs?: ReadonlySet<string>;
	/** How long to wait for the router after a rollback (default 60 000 ms). */
	recoveryMs?: number;
	/** Resolves true when the router answers at the address in use. */
	probe: () => Promise<boolean>;
	/**
	 * Gate for confirming (default: always). Return false to withhold the
	 * confirm, e.g. while the UI waits for a handoff to a new address.
	 */
	shouldConfirm?: () => boolean | Promise<boolean>;
	onState?: (state: ApplyState) => void;
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
}

const NO_DATA = 5;
const PERMISSION_DENIED = 6;

/** Configs whose reload can cut connectivity (uhttpd: the listeners the UI is served on). */
export const NETWORK_CONFIGS = new Set([
	'network',
	'wireless',
	'firewall',
	'dhcp',
	'uhttpd',
	'babeld',
]);

function ubusCode(e: unknown): number | undefined {
	return e instanceof RpcError && e.kind === 'ubus' ? e.code : undefined;
}

export function clampTimeout(t: number | undefined): number {
	return Math.min(600, Math.max(30, Math.round(t ?? 90)));
}

/** Run the full apply protocol for the model's local edits and pending changes. */
export async function applyChanges(model: UciModel, opts: ApplyOptions): Promise<ApplyState> {
	const now = opts.now ?? (() => Date.now());
	const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
	const rollback = opts.rollback ?? true;
	const timeout = clampTimeout(opts.timeout);
	let appliedAt: number;
	const emit = (s: ApplyState) => {
		opts.onState?.(s);
		return s;
	};

	try {
		emit({ phase: 'saving' });
		if (model.dirty) await model.save();
		else await model.refreshPending();
		if (model.pendingCount === 0) return emit({ phase: 'confirmed' });

		emit({ phase: 'applying' });
		appliedAt = now();
		try {
			await model.api.apply(rollback, rollback ? timeout : undefined);
		} catch (error) {
			// A session without the right to apply is refused by uhttpd (a JSON-RPC
			// error). rpcd itself answers this while another session's rollback
			// window is open; the changes stay pending and can be applied later.
			if (ubusCode(error) !== PERMISSION_DENIED) throw error;
			return emit({ phase: 'failed', busy: true, error });
		}
	} catch (error) {
		return emit({ phase: 'failed', error });
	}

	if (!rollback) {
		await sleep(opts.holdoffMs ?? 5000);
		await refresh(model);
		return emit({ phase: 'confirmed' });
	}

	const deadline = now() + timeout * 1000;
	const remaining = () => Math.max(0, Math.ceil((deadline - now()) / 1000));
	emit({ phase: 'confirming', remaining: remaining() });
	await sleep(opts.holdoffMs ?? 5000);

	// Confirm only once the probe has kept succeeding for the settle window:
	// a reload that has not started yet must not be mistaken for success.
	// model.pending still lists what was just applied (refreshed only after the outcome).
	const risky = Object.keys(model.pending).some(
		(c) => NETWORK_CONFIGS.has(c) || opts.connectivityConfigs?.has(c),
	);
	const settleMs = opts.settleMs ?? (risky ? 10_000 : 2_000);
	let okSince: number | null = null;
	let confirmSent = false;
	while (now() < deadline) {
		emit({ phase: 'confirming', remaining: remaining() });
		if (await safe(opts.probe)) okSince ??= now();
		else okSince = null;
		if (
			okSince !== null &&
			now() - okSince >= settleMs &&
			(await (opts.shouldConfirm?.() ?? true))
		) {
			try {
				await model.api.confirm();
				await refresh(model);
				return emit({ phase: 'confirmed' });
			} catch (e) {
				// NO_DATA: nothing pending any more. Either an earlier confirm arrived
				// and only its reply was lost, or the router already rolled back, which
				// it cannot do before the timeout has passed.
				if (ubusCode(e) === NO_DATA) {
					if (!confirmSent || now() - appliedAt >= timeout * 1000) break;
					await refresh(model);
					return emit({ phase: 'confirmed' });
				}
				confirmSent = true;
			}
		}
		await sleep(opts.probeIntervalMs ?? 1000);
	}

	// Rolled back (or about to be): wait for the router to answer again.
	emit({ phase: 'confirming', remaining: 0 });
	const until = now() + (opts.recoveryMs ?? 60_000);
	while (now() < until && !(await safe(opts.probe))) await sleep(opts.probeIntervalMs ?? 1000);
	await refresh(model);
	return emit({ phase: 'rolled-back' });
}

async function safe(probe: () => Promise<boolean>): Promise<boolean> {
	try {
		return await probe();
	} catch {
		return false;
	}
}

async function refresh(model: UciModel): Promise<void> {
	try {
		await model.reload();
		await model.refreshPending();
	} catch {
		// The mirror refreshes on the next page load; the outcome stands.
	}
}
