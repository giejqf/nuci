<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- All options of one camera, in the dialog of the camera list. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Fields,
		getNuciContext,
		Select,
		Tabs,
		TextField,
		Toggle,
		validators,
		type Validator,
	} from '@nuci/ui';
	import {
		absolutePath,
		control,
		DEFAULTS,
		deviceNode,
		fileMode,
		FORMATS,
		instanceId,
		resolution,
		sinkName,
	} from './ustreamer';

	interface Props {
		id: string;
		devices: string[];
		portFree: Validator;
	}
	let { id, devices, portFree }: Props = $props();
	const uci = getNuciContext().uci;
	const at = $derived(`ustreamer.${id}`);
	const { all, integer, port } = validators;

	const plain = (values: string[]) => values.map((v) => ({ value: v, label: v }));
	const automatic = $derived({ value: '', label: t('app.ustreamer.automatic') });
	const encoders = $derived([
		{ value: 'CPU', label: t('app.ustreamer.encoder_cpu') },
		{ value: 'HW', label: t('app.ustreamer.encoder_hw') },
		{ value: 'M2M-VIDEO', label: t('app.ustreamer.encoder_video') },
		{ value: 'M2M-IMAGE', label: t('app.ustreamer.encoder_image') },
	]);
	const flips = $derived([
		{ value: '', label: t('app.ustreamer.no_change') },
		{ value: '1', label: t('app.ustreamer.yes') },
		{ value: '0', label: t('app.ustreamer.no') },
		{ value: 'default', label: t('app.ustreamer.default') },
	]);
	const sinks = [
		{ key: 'jpeg', kind: 'JPEG' },
		{ key: 'raw', kind: 'RAW' },
		{ key: 'h264', kind: 'H.264' },
	];
	const controls = [
		{ key: 'brightness', auto: true },
		{ key: 'contrast' },
		{ key: 'saturation' },
		{ key: 'hue', auto: true },
		{ key: 'gamma' },
		{ key: 'sharpness' },
		{ key: 'gain', auto: true },
		{ key: 'white_balance', auto: true },
		{ key: 'backlight_compensation' },
		{ key: 'color_effect' },
		{ key: 'rotate' },
	];
</script>

<Tabs
	tabs={['general', 'capture', 'http', 'sinks', 'image'].map((tab) => ({
		id: tab,
		label: t(`app.ustreamer.tab_${tab}`),
	}))}
>
	{#snippet children(tab)}
		{#if tab === 'general'}
			<Fields>
				<Toggle
					label={t('app.ustreamer.enabled')}
					uci="{at}.enabled"
					testid="ustreamer-enabled"
				/>
				<Toggle label={t('app.ustreamer.slowdown')} uci="{at}.slowdown" default={true} />
				<TextField
					label={t('app.ustreamer.device')}
					uci="{at}.device"
					placeholder={DEFAULTS.device}
					description={devices.length
						? t('app.ustreamer.device_found', { devices: devices.join(', ') })
						: undefined}
					validate={deviceNode}
					testid="ustreamer-device"
				/>
				<TextField
					label={t('app.ustreamer.resolution')}
					uci="{at}.resolution"
					placeholder={DEFAULTS.resolution}
					validate={resolution}
					testid="ustreamer-resolution"
				/>
				<Select
					label={t('app.ustreamer.format')}
					uci="{at}.format"
					options={plain(FORMATS)}
					placeholder={DEFAULTS.format}
				/>
				<TextField
					label={t('app.ustreamer.desired_fps')}
					uci="{at}.desired_fps"
					placeholder={DEFAULTS.desired_fps}
					validate={integer(0, 120)}
				/>
				<Select
					label={t('app.ustreamer.encoder')}
					uci="{at}.encoder"
					options={encoders}
					placeholder={t('app.ustreamer.encoder_cpu')}
				/>
				<TextField
					label={t('app.ustreamer.quality')}
					uci="{at}.quality"
					placeholder={DEFAULTS.quality}
					validate={integer(1, 100)}
				/>
				<Select
					label={t('app.ustreamer.log_level')}
					uci="{at}.log_level"
					options={['0', '1', '2', '3'].map((v) => ({
						value: v,
						label: t(`app.ustreamer.log_${v}`),
					}))}
					placeholder={t('app.ustreamer.log_0')}
				/>
				<TextField
					label={t('app.ustreamer.exit_on_no_clients')}
					uci="{at}.exit_on_no_clients"
					placeholder="0"
					description={t('app.ustreamer.exit_help')}
					validate={integer(0, 86400)}
				/>
			</Fields>
		{:else if tab === 'capture'}
			<Fields>
				<TextField
					label={t('app.ustreamer.input')}
					uci="{at}.input"
					placeholder="0"
					validate={integer(0, 128)}
				/>
				<TextField
					label={t('app.ustreamer.min_frame_size')}
					uci="{at}.min_frame_size"
					placeholder="128"
					validate={integer(1, 8192)}
				/>
				<TextField
					label={t('app.ustreamer.device_timeout')}
					uci="{at}.device_timeout"
					placeholder={DEFAULTS.device_timeout}
					validate={integer(1, 60)}
				/>
				<TextField
					label={t('app.ustreamer.device_error_delay')}
					uci="{at}.device_error_delay"
					placeholder="1"
					validate={integer(1, 60)}
				/>
				<TextField
					label={t('app.ustreamer.buffers')}
					uci="{at}.buffers"
					placeholder={t('app.ustreamer.automatic')}
					validate={integer(1, 32)}
				/>
				<TextField
					label={t('app.ustreamer.workers')}
					uci="{at}.workers"
					placeholder={t('app.ustreamer.automatic')}
					description={t('app.ustreamer.workers_help')}
					validate={integer(1, 32)}
				/>
				<Select
					label={t('app.ustreamer.tv_standard')}
					uci="{at}.tv_standard"
					options={[automatic, ...plain(['PAL', 'NTSC', 'SECAM'])]}
				/>
				<Select
					label={t('app.ustreamer.io_method')}
					uci="{at}.io_method"
					options={plain(['MMAP', 'USERPTR'])}
					placeholder="MMAP"
				/>
				<TextField
					label={t('app.ustreamer.m2m_device')}
					uci="{at}.m2m_device"
					placeholder={t('app.ustreamer.automatic')}
					validate={deviceNode}
				/>
				<Toggle label={t('app.ustreamer.persistent')} uci="{at}.persistent" />
				<Toggle label={t('app.ustreamer.dv_timings')} uci="{at}.dv_timings" />
				<Toggle
					label={t('app.ustreamer.allow_truncated_frames')}
					uci="{at}.allow_truncated_frames"
				/>
				<Toggle label={t('app.ustreamer.format_swap_rgb')} uci="{at}.format_swap_rgb" />
			</Fields>
		{:else if tab === 'http'}
			<Fields>
				<TextField
					label={t('app.ustreamer.host')}
					uci="{at}.host"
					placeholder={DEFAULTS.host}
					description={t('app.ustreamer.host_help')}
					validate={(v) => validators.ipaddr(v) && validators.hostname(v)}
					testid="ustreamer-host"
				/>
				<TextField
					label={t('app.ustreamer.port')}
					uci="{at}.port"
					placeholder={DEFAULTS.port}
					validate={all(port, portFree)}
					testid="ustreamer-port"
				/>
				<TextField
					label={t('app.ustreamer.user')}
					uci="{at}.user"
					description={t('app.ustreamer.user_help')}
					autocomplete="off"
				/>
				<TextField
					label={t('app.ustreamer.pass')}
					uci="{at}.pass"
					type="password"
					autocomplete="new-password"
				/>
				<TextField
					label={t('app.ustreamer.server_timeout')}
					uci="{at}.server_timeout"
					placeholder="10"
					validate={integer(1, 60)}
				/>
				<TextField
					label={t('app.ustreamer.drop_same_frames')}
					uci="{at}.drop_same_frames"
					placeholder="0"
					validate={integer(0, 120)}
				/>
				<TextField
					label={t('app.ustreamer.fake_resolution')}
					uci="{at}.fake_resolution"
					validate={resolution}
				/>
				<TextField
					label={t('app.ustreamer.instance_id')}
					uci="{at}.instance_id"
					validate={instanceId}
				/>
				<TextField
					label={t('app.ustreamer.allow_origin')}
					uci="{at}.allow_origin"
					placeholder="https://example.org"
				/>
				<TextField
					label={t('app.ustreamer.static')}
					uci="{at}.static"
					validate={absolutePath}
				/>
				<TextField
					label={t('app.ustreamer.unix')}
					uci="{at}.unix"
					placeholder="/var/run/ustreamer.sock"
					validate={absolutePath}
				/>
				<TextField
					label={t('app.ustreamer.unix_mode')}
					uci="{at}.unix_mode"
					placeholder="660"
					validate={fileMode}
				/>
				<Toggle label={t('app.ustreamer.unix_rm')} uci="{at}.unix_rm" />
				<Toggle label={t('app.ustreamer.tcp_nodelay')} uci="{at}.tcp_nodelay" />
			</Fields>
		{:else if tab === 'sinks'}
			<p class="text-base-content/70 text-sm">{t('app.ustreamer.sinks_help')}</p>
			{#each sinks as { key, kind } (key)}
				<Fields>
					<TextField
						label={t('app.ustreamer.sink_name', { kind })}
						uci="{at}.{key}_sink"
						placeholder="camera.{key}"
						validate={sinkName(key)}
						testid="ustreamer-{key}-sink"
					/>
					{#if uci.get('ustreamer', id, `${key}_sink`)}
						<TextField
							label={t('app.ustreamer.sink_mode', { kind })}
							uci="{at}.{key}_sink_mode"
							placeholder="660"
							validate={fileMode}
						/>
						<TextField
							label={t('app.ustreamer.sink_ttl', { kind })}
							uci="{at}.{key}_sink_client_ttl"
							placeholder="10"
							validate={integer(1, 60)}
						/>
						<TextField
							label={t('app.ustreamer.sink_timeout', { kind })}
							uci="{at}.{key}_sink_timeout"
							placeholder="1"
							validate={integer(1, 60)}
						/>
						{#if key === 'h264'}
							<TextField
								label={t('app.ustreamer.h264_bitrate')}
								uci="{at}.h264_bitrate"
								placeholder="5000"
								validate={integer(25, 20000)}
							/>
							<TextField
								label={t('app.ustreamer.h264_gop')}
								uci="{at}.h264_gop"
								placeholder="30"
								validate={integer(0, 60)}
							/>
							<TextField
								label={t('app.ustreamer.h264_m2m_device')}
								uci="{at}.h264_m2m_device"
								placeholder={t('app.ustreamer.automatic')}
								validate={deviceNode}
							/>
							<Toggle label={t('app.ustreamer.h264_boost')} uci="{at}.h264_boost" />
						{/if}
						<Toggle
							label={t('app.ustreamer.sink_rm', { kind })}
							uci="{at}.{key}_sink_rm"
						/>
					{/if}
				</Fields>
			{/each}
		{:else}
			<p class="text-base-content/70 text-sm">{t('app.ustreamer.image_help')}</p>
			<Fields>
				{#each controls as c (c.key)}
					<TextField
						label={t(`app.ustreamer.${c.key}`)}
						uci="{at}.{c.key}"
						placeholder={t('app.ustreamer.no_change')}
						validate={control(!!c.auto)}
						testid="ustreamer-{c.key}"
					/>
				{/each}
				<Select
					label={t('app.ustreamer.flip_horizontal')}
					uci="{at}.flip_horizontal"
					options={flips}
				/>
				<Select
					label={t('app.ustreamer.flip_vertical')}
					uci="{at}.flip_vertical"
					options={flips}
				/>
				<Toggle label={t('app.ustreamer.image_default')} uci="{at}.image_default" />
			</Fields>
		{/if}
	{/snippet}
</Tabs>
