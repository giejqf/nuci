// SPDX-License-Identifier: Apache-2.0
//
// Detached jobs (apk, sysupgrade -b/-r): started through
// /usr/libexec/nuci/run-job, state in /tmp/nuci-jobs/<name>/.

'use strict';

import { open, stat } from 'fs';
import { context, read_int, read_trim, read } from 'nuci.util';

const RUNNER = '/usr/libexec/nuci/run-job';
const JOBS = '/tmp/nuci-jobs';
const LOG_TAIL = 8192;

// The last `max` bytes of a file, without reading the rest of it.
function tail(path, max) {
	let f = open(path, 'r');

	if (!f)
		return '';

	let size = stat(path)?.size ?? 0;

	if (size > max)
		f.seek(size - max);

	let text = f.read(max) ?? '';
	f.close();

	return text;
}

function status(ctx, name) {
	ctx = context(ctx);

	let dir = `${JOBS}/${name}`;
	let pid = read_int(ctx, `${dir}/pid`);
	let finished = read_int(ctx, `${dir}/finished`);
	// The pid of a finished job may belong to another process by now.
	let running = finished == null && pid != null && read(ctx, `/proc/${pid}/stat`) != null;
	let out = { name, running };
	let cmd = read_trim(ctx, `${dir}/cmd`);

	if (cmd == null)
		return out;

	out.command = cmd;
	out.started = read_int(ctx, `${dir}/started`);
	out.log = tail(`${ctx.root}${dir}/log`, LOG_TAIL);

	if (!running) {
		// Read again: the job may have ended since.
		out.finished = finished ?? read_int(ctx, `${dir}/finished`);
		out.rc = read_int(ctx, `${dir}/rc`);
	}

	return out;
}

// Start `argv` as job `name`. Returns the job status, or a ubus status code:
// PERMISSION_DENIED (6) while a job of that name is still running.
function start(ctx, name, argv) {
	ctx = context(ctx);

	let rc = ctx.spawn([ RUNNER, name, ...argv ]);

	if (rc == 16)
		return 6; // busy: another job of this kind is running -> PERMISSION_DENIED

	if (rc != 0)
		return 9; // UNKNOWN_ERROR

	return status(ctx, name);
}

export { status, start, RUNNER, JOBS };
