// SPDX-License-Identifier: Apache-2.0
import { Play } from '@lucide/svelte';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { RpcError } from '@nuci/rpc';
import { createRawSnippet, flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Alert from './Alert.svelte';
import Button from './Button.svelte';
import { errorText } from './errors';
import ServiceControls from './ServiceControls.svelte';
import TabsHost from './test/TabsHost.svelte';
import TextArea from './TextArea.svelte';

const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }));

describe('Button', () => {
	it('names an icon-only button and shows the name as a tooltip', () => {
		render(Button, { icon: Play, label: 'Edit lan', size: 'xs' });
		const button = screen.getByRole('button', { name: 'Edit lan' });
		expect(button.title).toBe('Edit lan');
		expect(button.className).toContain('btn-square');
	});

	it('cannot be pressed while busy', () => {
		const onclick = vi.fn();
		render(Button, { busy: true, onclick, children: text('Save') });
		const button = screen.getByRole('button', { name: 'Save' });
		button.click();
		expect(onclick).not.toHaveBeenCalled();
		expect(button.getAttribute('aria-busy')).toBe('true');
	});

	it('renders a link for href and isolates new tabs', () => {
		render(Button, { href: 'http://192.168.1.1:9091', external: true, children: text('Open') });
		const link = screen.getByRole('link', { name: 'Open' });
		expect(link.getAttribute('rel')).toBe('noopener noreferrer');
	});
});

describe('Alert', () => {
	it('announces only errors assertively', () => {
		render(Alert, { kind: 'error', children: text('Broken') });
		render(Alert, { kind: 'warning', children: text('Careful') });
		expect(screen.getByRole('alert').textContent).toContain('Broken');
		expect(screen.getByRole('status').textContent).toContain('Careful');
	});
});

describe('ServiceControls', () => {
	const base = { testid: 'svc', onaction: () => {} };
	const disabled = (id: string) => (screen.getByTestId(id) as HTMLButtonElement).disabled;

	it('offers what the state allows and keeps every button in place', async () => {
		const onaction = vi.fn();
		render(ServiceControls, { ...base, onaction, running: true, enabled: false });
		expect([disabled('svc-start'), disabled('svc-stop'), disabled('svc-restart')]).toEqual([
			true,
			false,
			false,
		]);
		await fireEvent.click(screen.getByTestId('svc-enable'));
		expect(onaction).toHaveBeenCalledWith('enable');
		expect(screen.queryByTestId('svc-disable')).toBeNull();
	});

	it('refuses to start with invalid settings but can still stop', () => {
		render(ServiceControls, { ...base, running: true, blocked: true });
		expect(disabled('svc-restart')).toBe(true);
		expect(disabled('svc-stop')).toBe(false);
	});

	it('hides the buttons without write access and reports a failed job', () => {
		render(ServiceControls, { ...base, running: false, canControl: false, rc: 3 });
		expect(screen.queryByTestId('svc-start')).toBeNull();
		expect(screen.getByTestId('svc-failed').textContent).toContain('3');
	});

	it('says so when a start ends and nothing runs', async () => {
		vi.useFakeTimers();
		try {
			const { rerender } = render(ServiceControls, { ...base, running: false });
			await fireEvent.click(screen.getByTestId('svc-start'));
			await rerender({ busy: true });
			await rerender({ busy: false });
			expect(screen.queryByTestId('svc-failed')).toBeNull();
			// A page that polls passes the same values again before the time is up.
			vi.advanceTimersByTime(3000);
			await rerender({ running: false, busy: false });
			vi.advanceTimersByTime(2000);
			flushSync();
			expect(screen.getByTestId('svc-failed').textContent).toContain('did not start');
			await rerender({ running: true });
			expect(screen.queryByTestId('svc-failed')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('Tabs', () => {
	it('shows the tab of the field that keeps a form from being confirmed', async () => {
		render(TabsHost);
		const page = within(screen.getByTestId('page'));
		const tab = (name: string) =>
			screen.getAllByRole('tab', { name })[0]!.getAttribute('aria-selected');
		expect(tab('One')).toBe('true');
		await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
		expect(tab('Two')).toBe('true');
		expect(document.activeElement).toBe(screen.getByLabelText('Server'));
		expect(screen.getByRole('status').textContent).toBe('false');
		// Outside of a form only the panel in view exists.
		expect(page.queryByLabelText('Server')).toBeNull();
		// What does not depend on the tab stays, with what was typed.
		const notes = page.getByLabelText<HTMLInputElement>('Notes');
		await fireEvent.input(notes, { target: { value: 'draft' } });
		await fireEvent.click(page.getByRole('tab', { name: 'Two' }));
		expect(page.getByLabelText('Server')).toBeTruthy();
		expect(page.getByLabelText('Notes')).toBe(notes);
		expect(notes.value).toBe('draft');
	});
});

describe('TextArea', () => {
	it('labels the control and reports edits', async () => {
		const onchange = vi.fn();
		render(TextArea, { label: 'Hosts', value: 'a', onchange });
		await fireEvent.input(screen.getByLabelText('Hosts'), { target: { value: 'a\nb' } });
		expect(onchange).toHaveBeenCalledWith('a\nb');
	});
});

describe('errorText', () => {
	it('describes a status code, and keeps the message of other errors', () => {
		expect(errorText(new RpcError('ubus', 6, 'uci', 'get'))).toBe(
			'You do not have permission to do this.',
		);
		expect(errorText(new Error('short'))).toBe('short');
		expect(errorText('text')).toBe('text');
	});
});
