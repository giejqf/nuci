// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, readlink, readfile, writefile, chmod, glob, unlink, rmdir } from 'fs';
import { cursor } from 'uci';
import { connect } from 'ubus';
import { HOME, secure, engine, foreign, use_uci, issues, private_write } from 'nuci.app.mosquitto';

const bus = connect();
const ctx = { uci: cursor(), ubus: bus };
const native = '/etc/init.d/mosquitto';
const adapter = '/etc/init.d/nuci-mosquitto';
const state = HOME + '/native-boot';

function run(argv) {
	return system(argv) == 0;
}

function wait_dead(pid) {
	for (let n = 0; n < 12 && lstat('/proc/' + pid); n++)
		run([ '/bin/sleep', '1' ]);
	return !lstat('/proc/' + pid);
}

// Installing or upgrading the mosquitto package starts the stock service again.
function retire_native() {
	let former = engine(ctx, 'mosquitto');
	return run([ native, 'disable' ]) && (!former.present || (run([ native, 'stop' ]) && (!former.pid || wait_dead(former.pid))));
}

if (ARGV[0] == 'prepare') {
	let bad = use_uci(ctx) && length(issues(ctx)) > 0;
	exit(!engine(ctx, 'mosquitto').present && !foreign(ctx) && !bad && secure(ctx) ? 0 : 2);
}

if (ARGV[0] == 'service') {
	let action = ARGV[1];
	if (index([ 'start', 'stop', 'restart', 'enable', 'disable' ], action) < 0)
		exit(2);
	let bad = use_uci(ctx) && length(issues(ctx)) > 0;
	if (index([ 'start', 'restart' ], action) >= 0) {
		if (foreign(ctx) || bad)
			exit(2);
		if (!retire_native())
			exit(9);
	}
	exit(run([ adapter, action ]) ? 0 : 9);
}

if (index([ 'adopt', 'remove' ], ARGV[0]) < 0)
	exit(2);
if (lstat(state)?.type == 'link' || lstat(adapter)?.type == 'link')
	exit(2);

if (ARGV[0] == 'remove') {
	if (!lstat(state))
		exit(0);
	let current = engine(ctx, 'nuci-mosquitto');
	if (!run([ adapter, 'stop' ]) || !run([ adapter, 'disable' ]) || (current.pid && !wait_dead(current.pid)))
		exit(9);
	if (!run([ native, trim(readfile(state) ?? '') == '1' ? 'enable' : 'disable' ]))
		exit(9);
	if (current.running && !run([ native, 'start' ]))
		exit(9);
	unlink(adapter);
	unlink(state);
	rmdir(HOME);
	exit(0);
}

let first = lstat(state) == null;
let old = engine(ctx, 'mosquitto');
if (foreign(ctx) || !old.valid || (old.pid && readlink('/proc/' + old.pid + '/exe') != '/usr/sbin/mosquitto'))
	exit(16);
if (!secure(ctx))
	exit(2);
if (first) {
	if (lstat(adapter))
		exit(2);
	let native_boot = length(glob('/etc/rc.d/S[0-9][0-9]mosquitto') ?? []) > 0 ? '1\n' : '0\n';
	if (!private_write(ctx, state, native_boot))
		exit(9);
	if (!retire_native())
		exit(9);
}
let source = readfile('/usr/share/nuci/mosquitto/controller');
if (!source || !writefile(adapter, source) || !chmod(adapter, 493))
	exit(9);
if (first && !run([ adapter, trim(readfile(state) ?? '') == '1' ? 'enable' : 'disable' ]))
	exit(9);
if (first && old.running && !run([ adapter, 'start' ]))
	exit(9);
exit(0);
