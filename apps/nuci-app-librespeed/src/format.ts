// SPDX-License-Identifier: Apache-2.0
import { formatNumber, formatRate } from '@nuci/ui';
import type { Metric } from './api';

export const formatMs = (v: number) => `${formatNumber(v, v < 10 ? 2 : 1)} ms`;

/** LibreSpeed counts megabits; formatRate takes bytes. */
export const formatMbps = (v: number) => formatRate(v * 125000);

export const metricText = (metric: Metric, v: number | null | undefined) =>
	v == null ? '—' : metric.endsWith('_mbps') ? formatMbps(v) : formatMs(v);
