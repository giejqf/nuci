// SPDX-License-Identifier: Apache-2.0
// Fields bound to uci stage valid values only and never lose stored ones.
import { fireEvent, render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { UciModel, UciStore } from '@nuci/uci';
import { FakeRpcdUci } from '../../uci/src/test/fake-rpcd';
import DynamicList from './DynamicList.svelte';
import ListField from './ListField.svelte';
import Select from './Select.svelte';
import Host from './test/Host.svelte';
import TextField from './TextField.svelte';
import { ipaddr, port, required } from './validators';

let store: UciStore;
const show = (component: unknown, props: Record<string, unknown>) =>
	render(Host, { props: { ctx: { uci: store }, component, with: props } as never });
const get = (option: string) => store.get('app', 'main', option);
const type = async (el: HTMLElement, value: string) => {
	await fireEvent.input(el, { target: { value } });
	flushSync();
};

beforeEach(async () => {
	store = new UciStore(
		new UciModel(
			new FakeRpcdUci({
				app: {
					main: {
						'.anonymous': false,
						'.type': 'app',
						'.name': 'main',
						'.index': 0,
						port: '80',
						mode: 'legacy',
						server: ['1.1.1.1', '9.9.9.9'],
						interface: ['lan', 'gone'],
					},
				},
			}),
		),
	);
	await store.load('app');
});

describe('TextField', () => {
	it('shows invalid text but goes back to the value before the edit', async () => {
		show(TextField, { label: 'Port', uci: 'app.main.port', validate: port });
		const field = screen.getByLabelText('Port') as HTMLInputElement;
		await type(field, '9999');
		expect(get('port')).toBe('9999');
		await type(field, '99999');
		expect(field.value).toBe('99999');
		expect(field.getAttribute('aria-invalid')).toBe('true');
		expect(get('port')).toBe('80');
		expect(store.changes).toEqual([]);
		await type(field, '999');
		expect(get('port')).toBe('999');
		expect(field.getAttribute('aria-invalid')).toBe('false');
	});

	it('follows a value that is staged from elsewhere', async () => {
		show(TextField, { label: 'Port', uci: 'app.main.port', validate: port });
		const field = screen.getByLabelText('Port') as HTMLInputElement;
		await type(field, 'x');
		store.set('app', 'main', 'port', '443');
		flushSync();
		expect(field.value).toBe('443');
	});

	it('does not call an untouched empty field invalid', () => {
		show(TextField, { label: 'Name', uci: 'app.main.name', validate: required });
		expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('false');
		expect(screen.getByTestId('form-valid').textContent).toBe('false');
	});
});

describe('DynamicList', () => {
	it('keeps an invalid edit out of the list and says why', async () => {
		show(DynamicList, { label: 'Server', uci: 'app.main.server', validate: ipaddr });
		const first = screen.getByLabelText('Server 1') as HTMLInputElement;
		await fireEvent.change(first, { target: { value: '1.1.1' } });
		expect(first.value).toBe('1.1.1');
		expect(screen.getByRole('alert').textContent).toBeTruthy();
		expect(get('server')).toEqual(['1.1.1.1', '9.9.9.9']);
		await fireEvent.change(first, { target: { value: '8.8.8.8' } });
		expect(get('server')).toEqual(['8.8.8.8', '9.9.9.9']);
	});

	it('adds a typed entry when the field loses the focus', async () => {
		show(DynamicList, { label: 'Server', uci: 'app.main.server', validate: ipaddr });
		const entry = screen.getByLabelText('New entry for Server');
		await type(entry, '8.8.4.4');
		await fireEvent.blur(entry);
		expect(get('server')).toEqual(['1.1.1.1', '9.9.9.9', '8.8.4.4']);
	});
});

describe('choices', () => {
	const options = [
		{ value: 'lan', label: 'LAN' },
		{ value: 'wan', label: 'WAN' },
	];

	it('ListField keeps stored values it does not offer', async () => {
		show(ListField, { label: 'Interfaces', uci: 'app.main.interface', options });
		await fireEvent.click(screen.getByLabelText('WAN'));
		expect(get('interface')).toEqual(['lan', 'wan', 'gone']);
		await fireEvent.click(screen.getByLabelText('gone'));
		expect(get('interface')).toEqual(['lan', 'wan']);
	});

	it('ListField can require a choice', async () => {
		const validate = (v: string[]) => (v.length ? null : 'validate.required');
		show(ListField, { label: 'Interfaces', uci: 'app.main.none', options, validate });
		expect(screen.getByTestId('form-valid').textContent).toBe('false');
		await fireEvent.click(screen.getByLabelText('LAN'));
		flushSync();
		expect(screen.getByTestId('form-valid').textContent).toBe('true');
	});

	it('Select shows a stored value it does not offer', () => {
		show(Select, { label: 'Mode', uci: 'app.main.mode', options, placeholder: 'LAN' });
		expect((screen.getByLabelText('Mode') as HTMLSelectElement).value).toBe('legacy');
	});

	it('Select goes back to unset unless the option is required', async () => {
		show(Select, { label: 'Mode', uci: 'app.main.mode', options, placeholder: 'LAN' });
		await fireEvent.change(screen.getByLabelText('Mode'), { target: { value: '' } });
		expect(get('mode')).toBeUndefined();
		show(Select, {
			label: 'Needed',
			uci: 'app.main.port',
			options,
			placeholder: 'Choose…',
			validate: required,
		});
		const blank = (label: string) =>
			[...(screen.getByLabelText(label) as HTMLSelectElement).options].filter(
				(o) => !o.value,
			);
		expect(blank('Mode')).toHaveLength(1);
		expect(blank('Needed')).toHaveLength(0);
	});
});
