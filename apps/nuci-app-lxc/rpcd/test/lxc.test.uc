// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile, readfile, unlink, rmdir, symlink } from 'fs';
import { test, eq, ok, done } from 'harness';
import { settings, containers, images, details, status, storage, action, create, config_get, config_set } from 'nuci.app.lxc';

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
test('text with a line break never reaches a command, a path or the repository', () => {
	let before = length(calls);
	for (let bad in ['guest\n', 'guest\nother', '\nguest']) {
		eq(action(ctx, bad, 'start'), 2);
		eq(config_get(ctx, bad), 2);
		eq(config_set(ctx, bad, 'x', ''), 2);
		for (let field in ['name', 'distribution', 'release', 'variant'])
			eq(create(ctx, { name: 'clean', distribution: 'alpine', release: '3.22', variant: 'default', [field]: bad }), 2);
	}
	eq(action(ctx, 'guest', 'start\nstop'), 2);
	eq(length(calls), before);
	for (let field, bad in { url: 'repo.example\n--force', min_space: '100000\n', min_temp: '100000\n1' }) {
		let saved = cfg[field];
		cfg[field] = bad;
		eq(settings(ctx).valid, false);
		if (saved == null) delete cfg[field]; else cfg[field] = saved;
	}
});
test('reads the whole catalog, not only the end of the log', () => {
	let text = "Downloading the image index\n\n---\nDIST             RELEASE     ARCH   VARIANT  BUILD         \n---\n" +
		"alpine           3.22        arm64  default  20261117_13:01\n";
	for (let i = 0; i < 300; i++)
		text += sprintf('%-15s  %-10s  %-5s  %-7s  %-14s\n', 'distro' + i, 'current', 'arm64', 'default', '20261117_13:01');
	text += "alpine           3.22        arm64  default  20261117_13:01\n../bad  1  arm64  default  20261117_13:01\n---\n";
	for (let dir in ['/tmp', '/tmp/nuci-jobs', '/tmp/nuci-jobs/lxc-catalog']) mkdir(root + dir, 448);
	for (let file, value in { cmd: 'lxc-job catalog', log: text, started: '1', finished: '2', rc: '0' })
		writefile(`${root}/tmp/nuci-jobs/lxc-catalog/${file}`, value);
	let catalog = details(ctx).catalog;
	eq(length(catalog.images), 301);
	eq(catalog.images[0], { distribution: 'alpine', release: '3.22', variant: 'default' });
	eq(catalog.log, null);
	writefile(`${root}/tmp/nuci-jobs/lxc-catalog/rc`, '1');
	writefile(`${root}/tmp/nuci-jobs/lxc-catalog/log`, 'ERROR: Failed to download\n');
	eq(details(ctx).catalog.images, []);
	eq(details(ctx).catalog.log, 'ERROR: Failed to download\n');
	for (let file in ['cmd', 'log', 'started', 'finished', 'rc']) unlink(`${root}/tmp/nuci-jobs/lxc-catalog/${file}`);
	for (let dir in ['/tmp/nuci-jobs/lxc-catalog', '/tmp/nuci-jobs', '/tmp']) rmdir(root + dir);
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
