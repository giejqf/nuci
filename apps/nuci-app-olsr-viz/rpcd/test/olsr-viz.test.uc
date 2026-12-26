// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { graph, parse_txtinfo } from 'nuci.app.olsr_viz';

const SAMPLE = [
	'Table: Interfaces',
	'Name\tState\tMTU\tWLAN\tSrc-Adress\tMask\tDst-Adress',
	'br-lan\tUP\t1472\tNo\t192.168.1.1\t255.255.255.0\t192.168.1.255',
	'',
	'Table: Links',
	'Local IP\tRemote IP\tHyst.\tLQ\tNLQ\tCost',
	'192.168.1.1\t192.168.1.2\t0.00\t1.000\t1.000\t1.000',
	'',
	'Table: Topology',
	'Dest. IP\tLast hop IP\tLQ\tNLQ\tCost',
	'192.168.1.3\t192.168.1.2\t0.800\t0.800\t1.562',
	'',
	'Table: HNA',
	'Destination\tGateway',
	'10.22.0.0/24\t192.168.1.1',
	'',
	'Table: Routes',
	'Destination\tGateway IP\tMetric\tETX\tInterface',
	'192.168.1.3/32\t192.168.1.2\t2\t2.562\tbr-lan',
	''
];

test('parse_txtinfo: extracts nodes, edges, metrics, local flag, HNAs and hostnames', () => {
	let g = parse_txtinfo(join('\n', SAMPLE), {
		'192.168.1.1': 'router-a',
		'192.168.1.2': 'router-b'
	});
	eq(length(g.nodes), 3);
	eq(g.nodes[0], {
		ip: '192.168.1.1',
		hostname: 'router-a',
		metric: 0,
		local: true,
		hnas: [ '10.22.0.0/24' ]
	});
	eq(g.nodes[1].metric, 1);
	eq(g.nodes[1].hostname, 'router-b');
	eq(g.nodes[2].metric, 2);
	eq(length(g.edges), 2);
	eq(g.edges[0], { from: '192.168.1.1', to: '192.168.1.2', etx: '1.000' });
	eq(g.edges[1], { from: '192.168.1.3', to: '192.168.1.2', etx: '1.562' });
});

// Recorded from olsrd 2024.06.09-r4 in a five-node mesh (root - a - b - c, root - d).
const TXTINFO = readfile(getenv('NUCI_TEST_DIR') + '/../../apps/nuci-app-olsr-viz/rpcd/test/fixtures/txtinfo.txt');

test('parse_txtinfo: draws a router with several interfaces once', () => {
	let g = parse_txtinfo(TXTINFO, {});
	eq(map(g.nodes, (n) => [ n.ip, n.metric, n.local ]), [
		[ '10.99.0.1', 0, true ],
		[ '10.99.0.2', 1, false ],
		[ '10.99.1.2', 2, false ],
		[ '10.99.2.2', 3, false ],
		[ '10.99.4.2', 1, false ]
	]);
	eq(g.nodes[2].hnas, [ '10.33.0.0/24', '192.0.2.0/24' ]);
	eq(map(g.edges, (e) => [ e.from, e.to, e.etx ]), [
		[ '10.99.0.1', '10.99.0.2', '1.000' ],
		[ '10.99.0.1', '10.99.4.2', 'INFINITE' ],
		[ '10.99.1.2', '10.99.0.2', '1.000' ],
		[ '10.99.2.2', '10.99.1.2', '1.000' ]
	]);
	eq(g.truncated, false);
});

test('parse_txtinfo: bounds the graph and leaves unknown distances open', () => {
	let rows = [ 'Table: Topology', 'Dest. IP\tLast hop IP\tLQ\tNLQ\tCost' ];
	for (let i = 0; i < 300; i++)
		push(rows, `10.1.${i / 250}.${i % 250}\t10.2.0.1\t1.000\t1.000\t1.000`);
	let g = parse_txtinfo(join('\n', rows), {});
	eq(length(g.nodes), 256);
	eq(g.nodes[0].metric, null);
	eq(g.truncated, true);
	eq(parse_txtinfo('<html>\nTable: Links\n', {}).nodes, []);
	eq(parse_txtinfo(null, {}).edges, []);
});

test('graph: uses configured txtinfo port and returns empty graph when stopped', () => {
	let dir = mkdtemp('/tmp/nuci-olsr-viz-XXXXXX');
	mkdir(dir + '/var', 0o755);
	mkdir(dir + '/var/run', 0o755);
	writefile(dir + '/var/run/hosts_olsr', '192.168.1.1 local-gw\n');
	let uci = uci_stub({
		olsrd: {
			p0: { '.type': 'LoadPlugin', '.name': 'p0', library: 'olsrd_txtinfo.so.1.1', port: '2009' },
			p1: { '.type': 'LoadPlugin', '.name': 'p1', library: 'olsrd_nameservice.so.0.4', hosts_file: '/var/run/hosts_olsr' }
		}
	});
	let seen = null;
	let res = graph({
		root: dir,
		uci,
		ubus: ubus_stub({
			'service.list': { olsrd: { instances: { instance1: { running: true, pid: 55 } } } }
		}),
		run: (argv) => {
			seen = argv[-1];
			return join('\n', SAMPLE);
		}
	});
	eq(seen, 'http://127.0.0.1:2009/all');
	eq(res.running, true);
	eq(res.port, 2009);
	eq(res.nodes[0].hostname, 'local-gw');

	let stopped = graph({ root: dir, uci, ubus: ubus_stub({}) });
	eq(stopped.running, false);
	eq(stopped.nodes, []);
	eq(stopped.edges, []);
	system([ 'rm', '-rf', dir ]);
});

done();
