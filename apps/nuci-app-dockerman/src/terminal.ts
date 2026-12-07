// SPDX-License-Identifier: Apache-2.0
/** A bounded text terminal for Docker's 80×24 TTY; no HTML interpretation. */
export class Terminal {
	private grid = Array.from({ length: 24 }, () => Array<string>(80).fill(' '));
	private row = 0;
	private col = 0;
	private escape = '';
	private saved: [number, number] = [0, 0];
	write(text: string): string {
		for (const ch of text) {
			if (this.escape) {
				this.escape += ch;
				if (this.escape.length > 128) {
					this.escape = '';
					continue;
				}
				if (this.escape === '\x1b[' || this.escape === '\x1b]') continue;
				if (this.escape.startsWith('\x1b]')) {
					if (ch === '\x07' || this.escape.endsWith('\x1b\\')) this.escape = '';
					continue;
				}
				if (this.escape.startsWith('\x1b[') && /[\x40-\x7e]/.test(ch)) {
					this.csi(this.escape.slice(2, -1), ch);
					this.escape = '';
				} else if (this.escape.length === 2 && !['[', ']'].includes(ch)) {
					if (ch === '7') this.saved = [this.row, this.col];
					if (ch === '8') [this.row, this.col] = this.saved;
					this.escape = '';
				}
				continue;
			}
			if (ch === '\x1b') {
				this.escape = ch;
				continue;
			}
			if (ch === '\r') this.col = 0;
			else if (ch === '\n') {
				this.row++;
				this.scroll();
			} else if (ch === '\b') this.col = Math.max(0, this.col - 1);
			else if (ch === '\t') this.col = Math.min(79, (Math.floor(this.col / 8) + 1) * 8);
			else if (ch >= ' ' && ch !== '\x7f') {
				if (this.col >= 80) {
					this.col = 0;
					this.row++;
					this.scroll();
				}
				this.grid[this.row]![this.col++] = ch;
			}
		}
		return this.grid
			.map((r) => r.join('').trimEnd())
			.join('\n')
			.trimEnd();
	}
	private scroll() {
		if (this.row >= 24) {
			this.grid.shift();
			this.grid.push(Array<string>(80).fill(' '));
			this.row = 23;
		}
	}
	private csi(args: string, op: string) {
		const p = args.split(';').map((n) => Number(n) || 0),
			n = p[0] || 1;
		if (op === 'A') this.row = Math.max(0, this.row - n);
		if (op === 'B') this.row = Math.min(23, this.row + n);
		if (op === 'C') this.col = Math.min(79, this.col + n);
		if (op === 'D') this.col = Math.max(0, this.col - n);
		if (op === 'H' || op === 'f') {
			this.row = Math.min(23, Math.max(0, (p[0] || 1) - 1));
			this.col = Math.min(79, Math.max(0, (p[1] || 1) - 1));
		}
		if (op === 'G') this.col = Math.min(79, n - 1);
		if (op === 'J' && (p[0] === 2 || p[0] === 3)) {
			this.grid = Array.from({ length: 24 }, () => Array<string>(80).fill(' '));
		} else if (op === 'J' && !p[0]) {
			this.grid[this.row]!.fill(' ', this.col);
			for (let i = this.row + 1; i < 24; i++) this.grid[i]!.fill(' ');
		}
		if (op === 'K')
			this.grid[this.row]!.fill(
				' ',
				p[0] === 1 || p[0] === 2 ? 0 : this.col,
				p[0] === 1 ? this.col + 1 : 80,
			);
		if (op === 's') this.saved = [this.row, this.col];
		if (op === 'u') [this.row, this.col] = this.saved;
	}
}
export function terminalKey(
	event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): string | null {
	if (event.metaKey) return null;
	if (event.ctrlKey && event.key.length === 1) {
		const n = event.key.toUpperCase().charCodeAt(0);
		return n >= 64 && n <= 95 ? String.fromCharCode(n - 64) : null;
	}
	const special: Record<string, string> = {
		Enter: '\r',
		Backspace: '\x7f',
		Tab: '\t',
		Escape: '\x1b',
		ArrowUp: '\x1b[A',
		ArrowDown: '\x1b[B',
		ArrowRight: '\x1b[C',
		ArrowLeft: '\x1b[D',
		Home: '\x1b[H',
		End: '\x1b[F',
		Delete: '\x1b[3~',
	};
	const key = special[event.key] ?? (event.key.length === 1 ? event.key : null);
	return key && event.altKey ? '\x1b' + key : key;
}
