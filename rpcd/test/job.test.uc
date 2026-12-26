// SPDX-License-Identifier: Apache-2.0
'use strict';

import { test, eq, ok, here, done } from 'harness';
import { mkdtemp, mkdir, writefile, readfile, stat, unlink, rmdir, lsdir } from 'fs';
import { status, start, JOBS } from 'nuci.job';

const RUNNER = here() + '/../libexec/run-job';
const NAME = `nuci-test-${time()}`;
const DIR = `${JOBS}/${NAME}`;

function wait_for(path) {
	for (let i = 0; i < 100 && !stat(path); i++)
		sleep(50);

	return stat(path) != null;
}

// A job directory below a fixture root; `alive` creates /proc/<pid>/stat.
function fixture(files, alive) {
	let root = mkdtemp('/tmp/nuci-job-XXXXXX');

	for (let d in [ '/tmp', JOBS, `${JOBS}/x`, '/proc', '/proc/77' ])
		mkdir(root + d);

	for (let name, text in files)
		writefile(`${root}${JOBS}/x/${name}`, text);

	if (alive)
		writefile(root + '/proc/77/stat', '77 (sh) S 1');

	return { root };
}

test('a job runs until it has written `finished`', () => {
	let files = { cmd: 'apk update\n', started: '100\n', pid: '77\n', log: 'fetching\n' };

	eq(status(fixture(files, true), 'x'), { name: 'x', running: true, command: 'apk update', started: 100, log: 'fetching\n' });
	// The number of a finished job may belong to another process by now.
	eq(status(fixture({ ...files, rc: '1\n', finished: '120\n' }, true), 'x'),
		{ name: 'x', running: false, command: 'apk update', started: 100, log: 'fetching\n', finished: 120, rc: 1 });
	// Killed, e.g. by the OOM killer: it ended without a result.
	eq(status(fixture(files, false), 'x'),
		{ name: 'x', running: false, command: 'apk update', started: 100, log: 'fetching\n', finished: null, rc: null });
	eq(status(fixture({}, false), 'x'), { name: 'x', running: false });
});

test('status returns the last 8 KiB of the log', () => {
	let log = '';

	for (let i = 0; i < 2000; i++)
		log += `line ${i}\n`;

	let st = status(fixture({ cmd: 'x', started: '1', log }, false), 'x');

	eq(st.log, substr(log, -8192));
});

test('start: busy and other failures', () => {
	eq(start({ spawn: () => 16 }, 'x', [ 'true' ]), 6);
	eq(start({ spawn: () => 22 }, 'x', [ 'true' ]), 9);
});

test('run-job keeps the result, refuses a second job and replaces a finished one', () => {
	eq(system([ RUNNER, NAME, 'sh', '-c', 'echo out; echo err >&2; exit 3' ]), 0);
	ok(wait_for(DIR + '/finished'), 'finished');
	eq([ readfile(DIR + '/log'), readfile(DIR + '/rc') ], [ 'out\nerr\n', '3\n' ]);

	// The pid file now names a live process that is not our job.
	writefile(DIR + '/pid', '1\n');
	eq(system([ RUNNER, NAME, 'sleep', '1' ]), 0);
	ok(!stat(DIR + '/finished') && !stat(DIR + '/rc'), 'old result is gone');
	eq(system([ RUNNER, NAME, 'true' ]), 16);
	eq(status(null, NAME).running, true);
	ok(wait_for(DIR + '/finished'), 'second job finished');
	eq([ status(null, NAME).running, status(null, NAME).rc ], [ false, 0 ]);
});

test('run-job passes arguments on as they are and checks the name', () => {
	eq(system([ RUNNER, NAME, 'printf', '%s|', 'a b', '$(id)', '*' ]), 0);
	ok(wait_for(DIR + '/finished'));
	eq(readfile(DIR + '/log'), 'a b|$(id)|*|');

	for (let name in [ '', '../x', 'a b', "a\nb" ])
		eq(system([ RUNNER, name, 'true' ]), 22, name);
});

test('run-job gives services the umask of a boot and keeps other jobs private', () => {
	for (let c in [
		[ 'umask; : /etc/init.d/nut-server start', '0022\n' ],
		[ 'umask', '0077\n' ]
	]) {
		eq(system([ 'sh', '-c', 'umask 077; exec "$@"', 'sh', RUNNER, NAME, 'sh', '-c', c[0] ]), 0);
		ok(wait_for(DIR + '/finished'));
		eq(readfile(DIR + '/log'), c[1], c[0]);
	}
});

for (let f in lsdir(DIR) ?? [])
	unlink(`${DIR}/${f}`);
rmdir(DIR);

done();
