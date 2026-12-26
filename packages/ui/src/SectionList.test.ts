// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { UciModel, UciStore } from '@nuci/uci';
import { FakeRpcdUci } from '../../uci/src/test/fake-rpcd';
import SectionListHost from './test/SectionListHost.svelte';

let store: UciStore;

beforeEach(async () => {
	store = new UciStore(
		new UciModel(
			new FakeRpcdUci({
				dhcp: {
					h1: {
						'.anonymous': true,
						'.type': 'host',
						'.name': 'h1',
						'.index': 0,
						name: 'nas',
						mac: 'aa:bb:cc:dd:ee:ff',
						ip: '192.168.1.20',
					},
				},
			}),
		),
	);
	await store.load('dhcp');
});

describe('SectionList', () => {
	it('lists, adds, cancels and deletes sections (staged)', async () => {
		render(SectionListHost, { props: { store } });
		expect(screen.getByText('nas')).toBeTruthy();

		await fireEvent.click(screen.getByTestId('hosts-add'));
		// An open add dialog stages nothing yet.
		expect(store.changes).toEqual([]);
		expect(store.totalChanges).toBe(0);
		// Done on an incomplete form shows what is missing and stays open.
		await fireEvent.click(screen.getByTestId('hosts-done'));
		expect(screen.getByRole('alert').textContent).toBeTruthy();
		expect(store.changes).toEqual([]);
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'printer' } });
		await fireEvent.click(screen.getByTestId('hosts-done'));
		await waitFor(() => expect(screen.getByText('printer')).toBeTruthy());
		expect(store.sections('dhcp', 'host')).toHaveLength(2);

		await fireEvent.click(screen.getByTestId('hosts-add'));
		await fireEvent.click(screen.getByText('Cancel'));
		expect(store.sections('dhcp', 'host')).toHaveLength(2);
		expect(store.changes.map((c) => c.kind)).toEqual(['add']);

		await fireEvent.click(screen.getByLabelText('Delete nas'));
		expect(store.sections('dhcp', 'host').map((s) => s.name)).toEqual(['printer']);
		expect(store.changes.map((c) => c.kind)).toEqual(['remove', 'add']);
	});

	it('cancel undoes the edits of an existing section', async () => {
		render(SectionListHost, { props: { store } });
		await fireEvent.click(screen.getByLabelText('Edit nas'));
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'other' } });
		expect(store.totalChanges).toBe(1);
		await fireEvent.click(screen.getByText('Cancel'));
		expect(store.get('dhcp', 'h1', 'name')).toBe('nas');
		expect(store.totalChanges).toBe(0);
	});

	it('creates named sections and refuses a name that is taken', async () => {
		render(SectionListHost, { props: { store, named: { label: 'Section' } } });
		await fireEvent.click(screen.getByTestId('hosts-add'));
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'printer' } });
		const name = screen.getByTestId('hosts-name');
		for (const bad of ['h1', 'a-b', '']) {
			await fireEvent.input(name, { target: { value: bad } });
			await fireEvent.click(screen.getByTestId('hosts-done'));
			expect(store.changes).toEqual([]);
		}
		await fireEvent.input(name, { target: { value: 'h2' } });
		await fireEvent.click(screen.getByTestId('hosts-done'));
		expect(store.getSection('dhcp', 'h2')).toMatchObject({ '.type': 'host', name: 'printer' });
		expect(store.sections('dhcp', 'host')).toHaveLength(2);
		expect(store.changes.map((c) => c.kind)).toEqual(['add']);
	});

	it('keeps entries that are in use and reports deleted ones', async () => {
		const removed: string[] = [];
		let reason: string | null = 'Used by a rule.';
		render(SectionListHost, {
			props: { store, canRemove: () => reason, onremove: (s: string) => removed.push(s) },
		});
		await fireEvent.click(screen.getByLabelText('Delete nas'));
		expect(store.sections('dhcp', 'host')).toHaveLength(1);
		expect(removed).toEqual([]);
		reason = null;
		await fireEvent.click(screen.getByLabelText('Delete nas'));
		expect(store.sections('dhcp', 'host')).toHaveLength(0);
		expect(removed).toEqual(['h1']);
	});

	it('moves entries', async () => {
		store.add('dhcp', 'host', 'h2', { name: 'printer' });
		render(SectionListHost, { props: { store, movable: true } });
		await fireEvent.click(await screen.findByLabelText('Move printer up'));
		expect(store.sections('dhcp', 'host').map((s) => s['.name'])).toEqual(['h2', 'h1']);
		expect((screen.getByLabelText('Move printer up') as HTMLButtonElement).disabled).toBe(true);
	});
});
