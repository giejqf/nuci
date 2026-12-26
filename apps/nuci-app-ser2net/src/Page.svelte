<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		Toggle,
		toasts,
		validators,
		type SelectOption,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { Plus } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { ser2netApi, type Ser2netStatus } from './api';
	import { connectorOption, device, listenHost } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ser2netApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-ser2net', 'write'));
	const writable = $derived(host.uci.canWrite('ser2net'));
	const { all, required, integer, port } = validators;

	let status = $state<Ser2netStatus | null>(null);
	let error = $state('');
	let starting = $state(false);
	let tab = $state('ports');

	const first = (type: string) => uci.sections('ser2net', type)[0]?.['.name'];
	const get = (id: string, option: string) => String(uci.get('ser2net', id, option) ?? '');
	const isOn = (id: string, option: string) => ['1', 'true'].includes(get(id, option));
	const control = $derived(first('controlport'));
	const defaults = $derived(first('default'));
	const leds = $derived(uci.sections('ser2net', 'led').map((s) => s['.name']));
	/** The init script starts nothing unless this is set (see the committed value). */
	const allowed = $derived(
		['1', 'true'].includes(String(uci.getBase('ser2net', 'global', 'enabled') ?? '')),
	);

	const options = (values: string[]): SelectOption[] =>
		values.map((value) => ({ value, label: value }));
	const SPEEDS = options(
		'300 600 1200 2400 4800 9600 19200 38400 57600 115200 230400 460800 921600 1000000 1500000'.split(
			' ',
		),
	);
	const PARITY: SelectOption[] = [
		{ value: 'none', label: t('app.ser2net.serial.parityNone') },
		{ value: 'even', label: t('app.ser2net.serial.parityEven') },
		{ value: 'odd', label: t('app.ser2net.serial.parityOdd') },
	];
	const PROTOCOLS: SelectOption[] = [
		{ value: 'telnet', label: t('app.ser2net.proxies.protoTelnet') },
		{ value: 'raw', label: t('app.ser2net.proxies.protoRaw') },
		{ value: 'rawlp', label: t('app.ser2net.proxies.protoRawlp') },
	];
	const label = (list: SelectOption[], value: string) =>
		list.find((o) => o.value === value)?.label ?? (value || '—');

	/** Two active ports with one number: ser2net serves only the first. */
	const freePort =
		(id: string): Validator =>
		(v) =>
			isOn(id, 'enabled') &&
			[...uci.sections('ser2net', 'proxy'), ...uci.sections('ser2net', 'controlport')].some(
				(s) => s['.name'] !== id && s.port === v && isOn(s['.name'], 'enabled'),
			)
				? 'app.ser2net.err.port_taken'
				: null;

	async function read() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}

	async function act(action: ServiceAction) {
		starting = true;
		try {
			await api.service(action);
		} catch (e) {
			toasts.error(String(e));
		}
		await read();
		starting = false;
	}

	onMount(() => {
		void uci.load('ser2net').catch((e) => (error = String(e)));
		return poll(read, 3000);
	});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if status}
	<Section title={t('ui.service.title')} description={t('app.ser2net.subtitle')}>
		<ServiceControls
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={starting || !!status.job.running}
			reload
			blocked={!allowed}
			rc={status.job.rc}
			onaction={act}
			testid="ser2net"
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.ser2net.pid', { pid: status.pid })}</Badge
					>{/if}
			{/snippet}
		</ServiceControls>
		{#if uci.getSection('ser2net', 'global')}
			<Fields>
				<Toggle
					label={t('app.ser2net.global.enabled')}
					uci="ser2net.global.enabled"
					description={t('app.ser2net.global.help')}
					testid="ser2net-allowed"
				/>
			</Fields>
		{/if}
	</Section>
{:else if !error}
	<Loading />
{/if}

{#if uci.isLoaded('ser2net')}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'ports', label: t('app.ser2net.tab.proxies') },
			{ id: 'leds', label: t('app.ser2net.tab.leds') },
			{ id: 'settings', label: t('app.ser2net.tab.settings') },
		]}
	>
		{#snippet children(active)}
			{#if active === 'ports'}
				<Section
					title={t('app.ser2net.tab.proxies')}
					description={t('app.ser2net.proxies.help')}
				>
					<SectionList
						config="ser2net"
						type="proxy"
						testid="ser2net-ports"
						columns={[
							{ option: 'port', label: t('app.ser2net.proxies.port'), mono: true },
							{
								option: 'protocol',
								label: t('app.ser2net.proxies.protocol'),
								format: (v) => label(PROTOCOLS, String(v ?? '')),
							},
							{
								option: 'device',
								label: t('app.ser2net.proxies.device'),
								mono: true,
							},
							{ option: 'baudrate', label: t('app.ser2net.serial.baudrate') },
							{
								option: 'enabled',
								label: t('app.ser2net.enabled'),
								format: (_, id) =>
									t(isOn(id, 'enabled') ? 'app.ser2net.yes' : 'app.ser2net.no'),
							},
						]}
						defaults={{
							enabled: '1',
							port: '',
							protocol: 'telnet',
							timeout: '0',
							device: status?.serial_devices[0] ?? '',
							baudrate: '115200',
							databits: '8',
							parity: 'none',
							stopbits: '1',
						}}
						addLabel={t('app.ser2net.proxies.add')}
						editTitle={t('app.ser2net.proxies.item')}
						empty={t('app.ser2net.proxies.empty')}
						editor={proxy}
					/>
				</Section>
			{:else if active === 'leds'}
				{#if status && status.leds.length > 0 && !status.led_trigger}
					<Alert kind="warning">{t('app.ser2net.leds.no_trigger')}</Alert>
				{/if}
				<Section
					title={t('app.ser2net.leds.title')}
					description={t('app.ser2net.leds.help')}
				>
					<SectionList
						config="ser2net"
						type="led"
						testid="ser2net-leds"
						named={{ label: t('app.ser2net.leds.name'), placeholder: 'tx' }}
						canRemove={(id) =>
							uci
								.sections('ser2net', 'proxy')
								.some((s) => s.led_tx === id || s.led_rx === id)
								? t('app.ser2net.leds.in_use', { name: id })
								: null}
						columns={[
							{ option: '.name', label: t('app.ser2net.leds.name') },
							{ option: 'device', label: t('app.ser2net.leds.device'), mono: true },
							{ option: 'duration', label: t('app.ser2net.leds.duration') },
						]}
						defaults={{
							driver: 'sysfs',
							device: status?.leds[0] ?? '',
							duration: '20',
							state: '1',
						}}
						addLabel={t('app.ser2net.leds.add')}
						editTitle={t('app.ser2net.leds.item')}
						empty={t('app.ser2net.leds.empty')}
						editor={led}
					/>
				</Section>
			{:else}
				<Section
					title={t('app.ser2net.defaults.title')}
					description={t('app.ser2net.defaults.help')}
				>
					{#if defaults}
						<Fields>
							{@render line(`ser2net.${defaults}`, defaults, 'speed')}
							<Toggle
								label={t('app.ser2net.serial.remctl')}
								uci="ser2net.{defaults}.remctl"
							/>
						</Fields>
					{:else}
						{@render create('default', { speed: '9600' })}
					{/if}
				</Section>
				<Section
					title={t('app.ser2net.control.title')}
					description={t('app.ser2net.control.help')}
				>
					{#if control}
						{@const on = isOn(control, 'enabled')}
						<Fields>
							<Toggle
								label={t('app.ser2net.control.enabled')}
								uci="ser2net.{control}.enabled"
								testid="ser2net-control-enabled"
							/>
							<TextField
								label={t('app.ser2net.control.host')}
								uci="ser2net.{control}.host"
								validate={listenHost}
								placeholder="localhost"
								description={t('app.ser2net.control.host_help')}
								testid="ser2net-control-host"
							/>
							<TextField
								label={t('app.ser2net.control.port')}
								uci="ser2net.{control}.port"
								validate={on ? all(required, port, freePort(control)) : port}
								testid="ser2net-control-port"
							/>
						</Fields>
					{:else}
						{@render create('controlport', {
							enabled: '0',
							host: 'localhost',
							port: '2000',
						})}
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet create(type: string, values: Record<string, string>)}
	{#if writable}
		<div>
			<Button icon={Plus} onclick={() => uci.add('ser2net', type, undefined, values)}
				>{t('app.ser2net.create')}</Button
			>
		</div>
	{:else}
		<p class="text-base-content/70 text-sm">{t('app.ser2net.unset')}</p>
	{/if}
{/snippet}

{#snippet line(at: string, id: string, speed: string)}
	<Select
		label={t('app.ser2net.serial.baudrate')}
		uci="{at}.{speed}"
		options={speed === 'speed'
			? SPEEDS
			: [{ value: '', label: t('app.ser2net.serial.default') }, ...SPEEDS]}
		testid="ser2net-speed"
	/>
	{#if get(id, speed)}
		<Select
			label={t('app.ser2net.serial.parity')}
			uci="{at}.parity"
			options={PARITY}
			placeholder={t('app.ser2net.serial.parityNone')}
		/>
		{#if get(id, 'parity')}
			<Select
				label={t('app.ser2net.serial.databits')}
				uci="{at}.databits"
				options={options(['5', '6', '7', '8'])}
				placeholder="8"
			/>
			<Select
				label={t('app.ser2net.serial.stopbits')}
				uci="{at}.stopbits"
				options={options(['1', '2'])}
				placeholder="1"
			/>
		{/if}
	{/if}
	<Toggle label={t('app.ser2net.serial.rtscts')} uci="{at}.rtscts" />
	<Toggle label={t('app.ser2net.serial.xonxoff')} uci="{at}.xonxoff" />
	<Toggle
		label={t('app.ser2net.serial.local')}
		uci="{at}.local"
		description={t('app.ser2net.serial.local_help')}
	/>
{/snippet}

{#snippet proxy(id: string)}
	{@const at = `ser2net.${id}`}
	<Fields>
		<Toggle label={t('app.ser2net.enabled')} uci="{at}.enabled" testid="ser2net-port-enabled" />
		<Select
			label={t('app.ser2net.proxies.protocol')}
			uci="{at}.protocol"
			options={PROTOCOLS}
			validate={required}
		/>
		<TextField
			label={t('app.ser2net.proxies.port')}
			uci="{at}.port"
			validate={all(required, port, freePort(id))}
			placeholder="5000"
			testid="ser2net-port"
		/>
		<TextField
			label={t('app.ser2net.proxies.device')}
			uci="{at}.device"
			validate={all(required, device)}
			placeholder="/dev/ttyUSB0"
			description={status?.serial_devices.length
				? t('app.ser2net.proxies.found', {
						devices: status.serial_devices.slice(0, 8).join(', '),
					})
				: t('app.ser2net.proxies.none_found')}
			testid="ser2net-device"
		/>
		{@render line(at, id, 'baudrate')}
		{#if get(id, 'protocol') === 'telnet'}
			<Toggle label={t('app.ser2net.serial.remctl')} uci="{at}.remctl" />
		{/if}
		<TextField
			label={t('app.ser2net.proxies.timeout')}
			uci="{at}.timeout"
			validate={integer(0, 2147483647)}
			placeholder="0"
			description={t('app.ser2net.proxies.timeout_help')}
		/>
		{#each ['led_tx', 'led_rx'] as option (option)}
			<Select
				label={t(`app.ser2net.proxies.${option}`)}
				uci="{at}.{option}"
				options={[
					{ value: '', label: t('app.ser2net.proxies.led_none') },
					...options(leds),
				]}
				validate={(v) => (v && !leds.includes(v) ? 'app.ser2net.err.led_missing' : null)}
			/>
		{/each}
		<DynamicList
			label={t('app.ser2net.proxies.options')}
			uci="{at}.options"
			validate={connectorOption}
			placeholder="nobreak"
		/>
	</Fields>
{/snippet}

{#snippet led(id: string)}
	{@const at = `ser2net.${id}`}
	<Fields>
		<Select
			label={t('app.ser2net.leds.device')}
			uci="{at}.device"
			options={options(status?.leds ?? [])}
			validate={required}
			testid="ser2net-led-device"
		/>
		<TextField
			label={t('app.ser2net.leds.duration')}
			uci="{at}.duration"
			validate={integer(1, 60000)}
			placeholder="10"
			testid="ser2net-led-duration"
		/>
		<Select
			label={t('app.ser2net.leds.state')}
			uci="{at}.state"
			options={[
				{ value: '1', label: t('app.ser2net.leds.state_on') },
				{ value: '0', label: t('app.ser2net.leds.state_off') },
			]}
			placeholder={t('app.ser2net.leds.state_on')}
		/>
	</Fields>
{/snippet}
