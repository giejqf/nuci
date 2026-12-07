// SPDX-License-Identifier: Apache-2.0
/** frps 0.66's INI allow_ports is a comma-separated scalar, not a UCI list. */
export function allowPorts(value: string): string | null {
	if (!value.trim()) return null;
	return value.split(',').every((entry) => {
		const match = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(entry.trim());
		if (!match) return false;
		const lo = Number(match[1]),
			hi = Number(match[2] ?? match[1]);
		return lo >= 1 && hi <= 65535 && lo <= hi;
	})
		? null
		: 'frps.invalid_ports';
}
