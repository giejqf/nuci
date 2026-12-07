// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile, readfile, unlink, rmdir, symlink } from 'fs';
import { test, eq, ok, done } from 'harness';
import { settings, containers, status, storage, action, create, config_get, config_set } from 'nuci.app.lxc';

let root = mkdtemp('/tmp/nuci-lxc-host-XXXXXX');
for (let path in ['/srv', '/srv/lxc', '/srv/lxc/guest'])
	mkdir(root + path, 448);
let config = root + '/srv/lxc/guest/config';
writefile(config, 'lxc.net.0.type = empty\n');
let cfg = { url: 'images.linuxcontainers.org' }, calls = [], running = 'STOPPED';
let ctx = {
	root,
	uci: { foreach: (_c, _s, fn) => fn(cfg) },
	run: argv => argv[4] == '/usr/bin/lxc-config' ? '/srv/lxc\n' :
		argv[4] == '/usr/bin/lxc-info' ? running + '\n' : 'NAME STATE\nguest STOPPED\n',
	spawn: argv => { push(calls, argv); return 0; }
};

test('lists only recognized native rows and reports native storage', () => {
	eq(containers('NAME STATE\nsafe RUNNING\n../escape STOPPED\nother OTHER\n'), [{ name: 'safe', state: 'RUNNING' }]);
	eq(status(ctx).containers, [{ name: 'guest', state: 'STOPPED' }]);
	eq(status(ctx).storage, '/srv/lxc');
});
test('creates missing native storage on demand and rejects linked parents', () => {
	let fresh = { ...ctx, run: () => '/srv/new/lxc\n' };
	eq(storage(fresh), null);
	eq(storage(fresh, 'prospective'), '/srv/new/lxc');
	eq(storage(fresh), null);
	eq(storage(fresh, 'create'), '/srv/new/lxc');
	eq(storage(fresh), '/srv/new/lxc');
	rmdir(root + '/srv/new/lxc');
	rmdir(root + '/srv/new');
	symlink(root + '/srv/lxc', root + '/srv/new');
	eq(storage(fresh, 'prospective'), null);
	eq(storage(fresh, 'create'), null);
	unlink(root + '/srv/new');
});
test('detached actions accept only known verbs, safe names, and exact image parts', () => {
	eq(action(ctx, '../escape', 'start'), 2);
	eq(action(ctx, 'guest', 'constructor'), 2);
	ok(type(action(ctx, 'guest', 'start')) == 'object');
	eq(calls[0], ['/usr/libexec/nuci/run-job', 'lxc', '/usr/libexec/nuci/lxc-job', 'start', 'guest']);
	eq(create(ctx, { name: 'guest', distribution: '-bad', release: 'stable', variant: 'default' }), 2);
	ok(type(create(ctx, { name: 'clean', distribution: 'alpine', release: '3.22', variant: 'default' })) == 'object');
});
test('checks repository syntax and both disk thresholds', () => {
	eq(settings(ctx).valid, true);
	cfg.url = 'repo.example/../images';
	eq(settings(ctx).valid, false);
	cfg.url = 'repo.example/images';
	cfg.min_temp = '49999';
	eq(settings(ctx).valid, false);
	cfg.min_temp = '50000';
	eq(settings(ctx).valid, true);
});
test('native config saves are optimistic, stopped-only and atomic', () => {
	let previous = config_get(ctx, 'guest');
	eq(previous.text, 'lxc.net.0.type = empty\n');
	running = 'RUNNING';
	eq(config_set(ctx, 'guest', 'new', previous.revision), 6);
	running = 'STOPPED';
	eq(config_set(ctx, 'guest', 'new', 'stale'), 2);
	eq(config_set(ctx, 'guest', 'new', previous.revision).text, 'new');
	eq(readfile(config), 'new');
	unlink(config);
	symlink('/etc/passwd', config);
	eq(config_get(ctx, 'guest'), 4);
});
unlink(config);
for (let path in ['/srv/lxc/guest', '/srv/lxc', '/srv', '']) rmdir(root + path);
done();
