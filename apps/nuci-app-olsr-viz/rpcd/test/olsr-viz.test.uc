// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile } from 'fs';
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
	let seen_port = null;
	let res = graph({
		root: dir,
		uci,
		ubus: ubus_stub({
			'service.list': { olsrd: { instances: { instance1: { running: true, pid: 55 } } } }
		}),
		query: (port) => {
			seen_port = port;
			return join('\n', SAMPLE);
		}
	});
	eq(seen_port, 2009);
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
