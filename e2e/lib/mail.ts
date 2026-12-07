// SPDX-License-Identifier: Apache-2.0
// Synthetic SMTP/POP fixtures use an SSH channel to guest loopback only.
import { spawn } from 'node:child_process';
import { Duplex } from 'node:stream';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';
import { fileURLToPath } from 'node:url';
export function guestChannel(port: number): Duplex {
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid guest port');
	const command = `. tools/qemu/common.sh
exec ssh -p "$NUCI_SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o BatchMode=yes -i "$RUN_DIR/id_ed25519" -W "127.0.0.1:$1" root@127.0.0.1`;
	const child = spawn('bash', ['-c', command, '--', String(port)], {
		cwd: fileURLToPath(new URL('../..', import.meta.url)),
		stdio: ['pipe', 'pipe', 'pipe'],
	});
	let diagnostic = '';
	child.stderr.on('data', (b) => {
		diagnostic = (diagnostic + String(b)).slice(-1024);
	});
	const socket = new Duplex({
		read() {
			child.stdout.resume();
		},
		write(data, encoding, callback) {
			child.stdin.write(data, encoding, callback);
		},
		final(callback) {
			child.stdin.end();
			callback();
		},
		destroy(error, callback) {
			child.kill('SIGTERM');
			callback(error);
		},
	});
	child.stdout.on('data', (b) => {
		if (!socket.destroyed && !socket.push(b)) child.stdout.pause();
	});
	child.stdout.on('end', () => {
		if (!socket.destroyed) socket.push(null);
	});
	child.on('error', (e) => socket.destroy(e));
	child.on('exit', (code) => {
		if (code && code !== 255 && !socket.destroyed)
			socket.destroy(new Error(diagnostic || 'Guest channel closed'));
	});
	return socket;
}
export class MailSession {
	private buffer = '';
	private lines: string[] = [];
	private pending: {
		resolve: (line: string) => void;
		reject: (e: Error) => void;
		timer: ReturnType<typeof setTimeout>;
	}[] = [];
	private onData = (chunk: Buffer) => {
		this.buffer += chunk.toString('utf8');
		let index: number;
		while ((index = this.buffer.indexOf('\n')) >= 0) {
			const line = this.buffer.slice(0, index).replace(/\r$/, '');
			this.buffer = this.buffer.slice(index + 1);
			const waiter = this.pending.shift();
			if (waiter) {
				clearTimeout(waiter.timer);
				waiter.resolve(line);
			} else this.lines.push(line);
		}
	};
	private onError = (error: Error) => {
		for (const p of this.pending) {
			clearTimeout(p.timer);
			p.reject(error);
		}
		this.pending = [];
	};
	private onEnd = () => this.onError(new Error('Mail connection ended'));
	constructor(private socket: Duplex) {
		this.attach();
	}
	private attach() {
		this.socket.on('data', this.onData);
		this.socket.on('error', this.onError);
		this.socket.on('end', this.onEnd);
	}
	private detach() {
		this.socket.off('data', this.onData);
		this.socket.off('error', this.onError);
		this.socket.off('end', this.onEnd);
	}
	line(): Promise<string> {
		if (this.lines.length) return Promise.resolve(this.lines.shift()!);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('Mail response timeout')), 15000);
			this.pending.push({ resolve, reject, timer });
		});
	}
	async smtp(command?: string): Promise<string[]> {
		if (command !== undefined) this.socket.write(command + '\r\n');
		const out: string[] = [];
		for (let i = 0; i < 100; i++) {
			const line = await this.line();
			out.push(line);
			if (/^\d{3} /.test(line)) return out;
		}
		throw new Error('SMTP response too long');
	}
	async pop(command?: string, multiline = false): Promise<string[]> {
		if (command !== undefined) this.socket.write(command + '\r\n');
		const first = await this.line(),
			out = [first];
		if (multiline && first.startsWith('+OK'))
			for (let i = 0; i < 2000; i++) {
				const line = await this.line();
				if (line === '.') return out;
				out.push(line.startsWith('..') ? line.slice(1) : line);
			}
		return out;
	}
	async startTls(ca: string, protocol: 'smtp' | 'pop' = 'smtp'): Promise<void> {
		const reply = protocol === 'smtp' ? await this.smtp('STARTTLS') : await this.pop('STLS');
		if (!(protocol === 'smtp' ? reply[0]?.startsWith('220') : reply[0]?.startsWith('+OK')))
			throw new Error('STARTTLS rejected');
		this.detach();
		this.buffer = '';
		this.lines = [];
		const socket: TLSSocket = tlsConnect({
			socket: this.socket,
			ca,
			servername: 'localhost',
			rejectUnauthorized: true,
		});
		this.socket = socket;
		this.attach();
		await new Promise<void>((resolve, reject) => {
			socket.once('secureConnect', resolve);
			socket.once('error', reject);
		});
	}
	close() {
		this.socket.destroy();
		this.onEnd();
	}
}
