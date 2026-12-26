// SPDX-License-Identifier: Apache-2.0
// Closing the zone dialog stages the forwardings and renames chosen in it.
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { UciModel, UciStore } from '@nuci/uci';
import { flushSync, tick } from 'svelte';
import { beforeEach, expect, it, vi } from 'vitest';
import { FakeRpcdUci } from '../../../../../packages/uci/src/test/fake-rpcd';
import Host from '../../../../../packages/ui/src/test/Host.svelte';
import { forwardsFrom } from './zones';
import Zones from './Zones.svelte';

const lab = vi.hoisted(() => ({ uci: null as unknown }));
vi.mock('../../lib/services', () => ({
	get uci() {
		return lab.uci;
	},
}));
vi.mock('../../lib/session.svelte', () => ({ session: { canWriteUci: () => true } }));

const section = (type: string, index: number, values: Record<string, unknown>) => ({
	'.anonymous': true,
	'.type': type,
	'.name': `cfg${index}`,
	'.index': index,
	...values,
});
let uci: UciStore;

beforeEach(async () => {
	const all = [
		section('zone', 0, { name: 'lan', input: 'ACCEPT', network: ['lan'] }),
		section('zone', 1, { name: 'wan', input: 'REJECT', network: ['wan'] }),
		section('forwarding', 2, { src: 'lan', dest: 'wan' }),
		section('rule', 3, { name: 'Allow-Ping', src: 'lan' }),
	];
	uci = new UciStore(
		new UciModel(
			new FakeRpcdUci({
				firewall: Object.fromEntries(all.map((s) => [s['.name'], s])),
				network: { lan: { ...section('interface', 0, {}), '.name': 'lan' } },
			} as never),
		),
	);
	lab.uci = uci;
	await Promise.all([uci.load('firewall'), uci.load('network')]);
	render(Host, { props: { ctx: { uci }, component: Zones, with: {} } as never });
	flushSync();
});

const click = async (el: HTMLElement) => {
	await fireEvent.click(el);
	await tick();
	flushSync();
};
const type = async (el: HTMLElement, value: string) => {
	await fireEvent.input(el.querySelector('input') ?? el, { target: { value } });
	flushSync();
};
const forward = (zone: string) =>
	within(screen.getByTestId('zone-forwards')).getByLabelText(zone) as HTMLInputElement;

it('stages the forwardings of a new zone', async () => {
	await click(screen.getByTestId('zones-add'));
	await type(screen.getByTestId('zone-name'), 'guest');
	await click(forward('wan'));
	expect(uci.changes).toEqual([]);
	await click(screen.getByTestId('zones-done'));
	expect(forwardsFrom(uci, 'guest')).toEqual(['wan']);
	expect(screen.getByRole('row', { name: /^guest/ }).textContent).toContain('wan');
});

it('stages nothing when the dialog of a zone is cancelled', async () => {
	await click(screen.getByTestId('zones-edit-cfg0'));
	await type(screen.getByTestId('zone-name'), 'home');
	await click(forward('wan'));
	await click(screen.getByRole('button', { name: 'Cancel' }));
	expect(uci.changes).toEqual([]);
	expect(forwardsFrom(uci, 'lan')).toEqual(['wan']);
});

it('renames the zone in the rules and forwardings that refer to it', async () => {
	await click(screen.getByTestId('zones-edit-cfg0'));
	await type(screen.getByTestId('zone-name'), 'home');
	await click(screen.getByTestId('zones-done'));
	expect(forwardsFrom(uci, 'home')).toEqual(['wan']);
	expect(uci.get('firewall', 'cfg3', 'src')).toBe('home');
});
