// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, mkdtemp, mkdir, readfile, symlink, writefile } from 'fs';
import { status, get_custom, write_custom, service } from 'nuci.app.tor';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

const ONION = '42w6peg7jnofbmoy6lklfvl64uul6ynlbectlpwyie3k3ojnjtoixiid.onion';

let root = mkdtemp('/tmp/nuci-tor-test-XXXXXX');

for (let dir in [ 'etc', 'etc/init.d', 'etc/rc.d', 'etc/config', 'etc/tor', 'etc/tor/hidden_service',
	'etc/tor/hidden_service/web', 'etc/tor/hidden_service/odd', 'usr', 'usr/sbin', 'tmp',
	'tmp/nuci-jobs', 'tmp/nuci-jobs/tor', 'var', 'var/run', 'var/run/tor' ])
	mkdir(`${root}/${dir}`, 0o755);

writefile(`${root}/etc/init.d/tor`, '#!/bin/sh\n');
writefile(`${root}/usr/sbin/tor`, '');
writefile(`${root}/etc/tor/hidden_service/web/hostname`, `${ONION}\n`);
writefile(`${root}/etc/tor/hidden_service/odd/hostname`, 'not an address\n');

let instance = { running: true, pid: 6161 };
let config = { tor: { conf: { tail_include: [ '/etc/tor/torrc_custom' ] } } };
let spawned = null;
let ctx = {
	root,
	spawn: argv => { spawned = argv; return 0; },
	uci: { get: (c, s, o) => config[c]?.[s]?.[o] },
	ubus: { call: (obj, method, args) =>
		(obj == 'service' && method == 'list' && args.name == 'tor') ? { tor: { instances: { instance1: instance } } } : null },
};

// Tor also starts at boot when only tor-hs is registered.
let st = status(ctx);
assert(st.installed === true && st.enabled === false && st.running === true && st.pid === 6161, 'tor running');
writefile(`${root}/etc/rc.d/S52tor-hs`, '');
assert(status(ctx).enabled === true, 'tor-hs starts tor at boot');
assert(length(st.onion_services) == 1 && st.onion_services[0].name == 'web' && st.onion_services[0].hostname == ONION,
	'onion address found, other text ignored');

// Files that are newer than what Tor was started with.
function touch(path, when) {
	writefile(root + path, '');
	system([ 'touch', '-d', when, root + path ]);
}
touch('/tmp/torrc', '2026-01-01 10:00:00');
touch('/var/run/tor/torrc_generated', '2026-01-01 10:00:00');
touch('/etc/config/tor', '2026-01-01 09:00:00');
touch('/etc/config/tor-hs', '2026-01-01 09:00:00');
assert(status(ctx).restart_needed === false, 'up to date');
touch('/etc/config/tor-hs', '2026-01-01 11:00:00');
assert(status(ctx).restart_needed === true, 'onion services changed');
touch('/etc/config/tor-hs', '2026-01-01 09:00:00');
touch('/etc/tor/torrc_custom', '2026-01-01 11:00:00');
assert(status(ctx).restart_needed === true, 'custom file changed');
config.tor.conf.tail_include = [ '/var/run/tor/torrc_generated' ];
assert(status(ctx).restart_needed === false, 'custom file not included');

// A refused configuration: the reason comes from the log of the job.
instance = { running: false, exit_code: 1 };
let probe = status(ctx);
assert(probe.exit_code === 1 && probe.pid === null && probe.restart_needed === false, 'tor ended');
assert(length(probe.errors) == 0 && !('log' in probe.job), 'no job, no errors');
const LOG = "Info. Not updating tor configuration\n" +
	"Dec 25 05:16:15.658 [notice] Including configuration file \"/etc/tor/torrc_custom\".\n" +
	"Dec 25 05:16:15.659 [warn] Failed to parse/validate config: Unknown option 'FooBar'.  Failing.\n" +
	"Dec 25 05:16:15.659 [err] Reading config failed--see warnings above.\n";
for (let file, text in { cmd: 'tor-service restart', log: LOG, started: '100', finished: '101', rc: '1' })
	writefile(`${root}/tmp/nuci-jobs/tor/${file}`, text);
probe = status(ctx);
assert(length(probe.errors) == 1 &&
	probe.errors[0] == "Failed to parse/validate config: Unknown option 'FooBar'.  Failing.", 'names the reason');

// procd keeps starting Tor: it comes back by itself once the file is right.
mkdir(`${root}/proc`, 0o755);
mkdir(`${root}/proc/6161`, 0o755);
function started(seconds) {
	writefile(`${root}/proc/uptime`, '1000.50 900.00\n');
	writefile(`${root}/proc/6161/stat`, `6161 (tor) S 1 6161 6161 0 -1 4194560 1 0 0 0 5 2 0 0 20 0 1 0 ${100050 - seconds * 100} 9000 100\n`);
}
instance = { running: true, pid: 6161 };
config.tor.conf.tail_include = [ '/etc/tor/torrc_custom' ];
started(1);
assert(length(status(ctx).errors) == 1, 'an attempt that is about to fail');
started(60);
touch('/etc/tor/torrc_custom', `@${time() - 120}`);
probe = status(ctx);
assert(length(probe.errors) == 0, 'running again: the old reason is gone');
assert(probe.restart_needed === false, 'Tor started after the file was saved');
started(60.4);
touch('/etc/tor/torrc_custom', `@${time() - 60}`);
assert(status(ctx).restart_needed === false, 'saved in the second in which Tor started');
touch('/etc/tor/torrc_custom', `@${time() - 10}`);
assert(status(ctx).restart_needed === true, 'saved while Tor was running');

instance = { running: false, exit_code: 1 };
writefile(`${root}/tmp/nuci-jobs/tor/rc`, '0');
assert(length(status(ctx).errors) == 0, 'none after a success');

// The editor.
let wr = write_custom(ctx, 'SocksPort 127.0.0.1:9050\r\nLog notice syslog');
assert(wr.ok === true && readfile(`${root}/etc/tor/torrc_custom`) == 'SocksPort 127.0.0.1:9050\nLog notice syslog\n',
	'writes torrc_custom with a final newline');
assert((lstat(`${root}/etc/tor/torrc_custom`).mode & 0o077) == 0, 'readable by root only');
let rd = get_custom(ctx);
assert(rd.exists === true && rd.too_large === false && rd.content == 'SocksPort 127.0.0.1:9050\nLog notice syslog\n', 'reads it');
assert(write_custom(ctx, 'Log\u0000x') === STATUS.INVALID_ARGUMENT, 'refuses NUL');
assert(write_custom(ctx, 7) === STATUS.INVALID_ARGUMENT, 'refuses other types');
let big = 'x'; while (length(big) <= 32768) big += big;
assert(write_custom(ctx, big) === STATUS.INVALID_ARGUMENT, 'refuses more than it can read back');
writefile(`${root}/etc/tor/torrc_custom`, big);
rd = get_custom(ctx);
assert(rd.too_large === true && rd.content == '', 'does not hand out a part of a large file');
assert(write_custom(ctx, 'x') === STATUS.PERMISSION_DENIED && length(readfile(`${root}/etc/tor/torrc_custom`)) == length(big),
	'nor overwrites it');

for (let bad in [ 'bogus', 'reload', 'start\nstop', 'stop\n', null, [ 'start' ] ])
	assert(service(ctx, bad) === STATUS.INVALID_ARGUMENT, `rejects action ${bad}`);
assert(spawned === null, 'nothing was run for them');
service(ctx, 'restart');
assert(join(' ', slice(spawned, -2)) == '/usr/libexec/nuci/tor-service restart', 'runs the helper');

// Symlinks are refused.
let root2 = mkdtemp('/tmp/nuci-tor-sym-XXXXXX');
mkdir(`${root2}/etc`, 0o755);
mkdir(`${root2}/etc/tor`, 0o755);
symlink('/etc/passwd', `${root2}/etc/tor/torrc_custom`);
assert(get_custom({ root: root2 }) === STATUS.PERMISSION_DENIED, 'refuses symlink read');
assert(write_custom({ root: root2 }, 'x') === STATUS.PERMISSION_DENIED, 'refuses symlink write');

print('ok - tor ucode tests\n');
