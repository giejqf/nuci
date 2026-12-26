// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createRpc } from '../../packages/rpc/src/index';
import type { StrongSwanStatus } from '../../apps/nuci-app-strongswan-swanctl/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
const execFileAsync = promisify(execFile);
/** Synthetic; the punctuation is what swanctl.conf takes without quotes. */
const KEY = 'nuci-lab-only=a:b,c;$%&*()!';

async function ssh(script: string): Promise<string> {
	const child = execFileAsync(
		'bash',
		[
			'-c',
			`. tools/qemu/common.sh\nNUCI_SSH_PORT=${Number(process.env.NUCI_SSH_PORT ?? 2222)}\nlab_ssh 'sh -s'`,
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			encoding: 'utf8',
			timeout: 60000,
		},
	);
	child.child.stdin?.end(script);
	return (await child).stdout;
}

/** A second charon in a network namespace: 198.18.50.2, with 10.77.0.0/24 behind it. */
const HOME = '/tmp/nuci-e2e-swanctl-peer';
const PEER_UP = `
set -eu
mkdir -p ${HOME}/run
ip netns add nuciswan
ip link add nsw-a type veth peer name nsw-b
ip link set nsw-b netns nuciswan
ip addr add 198.18.50.1/24 dev nsw-a
ip link set nsw-a up
ip netns exec nuciswan ip addr add 198.18.50.2/24 dev nsw-b
ip netns exec nuciswan ip link set nsw-b up
ip netns exec nuciswan ip link set lo up
ip netns exec nuciswan ip addr add 10.77.0.1/24 dev lo
nft insert rule inet fw4 input iifname nsw-a accept
nft insert rule inet fw4 output oifname nsw-a accept
printf 'charon {\\n  install_routes = no\\n}\\n' > ${HOME}/strongswan.conf
umask 077
cat > ${HOME}/peer.conf <<'EOF_PEER'
connections {
  router {
    version = 2
    local_addrs = 198.18.50.2
    remote_addrs = 198.18.50.1
    proposals = aes256gcm128-prfsha384-curve25519
    local {
      auth = psk
      id = hq.example.org
    }
    remote {
      auth = psk
      id = router.example.org
    }
    children {
      lan {
        local_ts = 10.77.0.0/24
        remote_ts = 192.168.1.0/24
        esp_proposals = aes256gcm128-curve25519
      }
    }
  }
}
secrets {
  ike-router {
    secret = "${KEY.replace(/["\\]/g, '\\$&')}"
  }
}
EOF_PEER
cat > ${HOME}/run.sh <<'EOF_RUN'
mount --bind ${HOME}/run /tmp/run
export STRONGSWAN_CONF=${HOME}/strongswan.conf
/usr/lib/ipsec/charon > ${HOME}/charon.log 2>&1 &
echo $! > ${HOME}/charon.pid
for i in $(seq 1 20); do
	swanctl --load-all --noprompt --file ${HOME}/peer.conf > ${HOME}/load.log 2>&1 && break
	sleep 1
done
wait
EOF_RUN
ip netns exec nuciswan sh ${HOME}/run.sh > /dev/null 2>&1 &
for i in $(seq 1 30); do
	grep -q 'loaded 1 connections' ${HOME}/load.log 2>/dev/null && exit 0
	sleep 1
done
exit 1
`;
const PEER_DOWN = `
[ -s ${HOME}/charon.pid ] && kill "$(cat ${HOME}/charon.pid)" 2>/dev/null && sleep 1
ip netns del nuciswan 2>/dev/null
ip link del nsw-a 2>/dev/null
for chain in input output; do
	for handle in $(nft -a list chain inet fw4 $chain | sed -n 's/.*"nsw-a".* # handle //p'); do
		nft delete rule inet fw4 $chain handle $handle
	done
done
rm -rf ${HOME}
true
`;

test('strongSwan: connection, tunnel and proposals staged in the UI bring up a real IKEv2 tunnel', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const veth = await ssh(
		'ip link add nsw-t type veth peer name nsw-u 2>/dev/null && ip link del nsw-t && ip netns list >/dev/null 2>&1 && echo ok || echo missing',
	);
	test.skip(veth.trim() !== 'ok', 'Requires kmod-veth and ip-full for the local peer.');

	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<StrongSwanStatus>('nuci.strongswan-swanctl', 'status', {});
	const original = await ssh('cat /etc/config/ipsec');
	const initial = await status();
	const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
	const done = async (list: string) => {
		await page.getByTestId(`strongswan-${list}-done`).click();
		await expect(page.getByTestId(`strongswan-${list}-editor`)).toBeHidden();
	};
	const idle = () =>
		expect.poll(async () => (await status()).job.running, { timeout: slow(30000) }).toBe(false);

	try {
		await ssh(PEER_DOWN);
		await ssh(PEER_UP);
		await ssh(`
			/etc/init.d/swanctl stop >/dev/null 2>&1
			printf "config remote 'nuci_kept'\\n\\toption enabled '0'\\n\\toption gateway '192.0.2.1'\\n\\toption authentication_method 'psk'\\n\\toption pre_shared_key 'nuci-lab-other'\\n\\toption nuci_unknown 'preserve'\\n" > /etc/config/ipsec
		`);

		await login(page, 'network/strongswan-swanctl');
		await expect(page.getByTestId('strongswan-ready')).toBeVisible();

		await tab('General');
		await page.getByTestId('strongswan-general-add').click();
		await page.getByTestId('strongswan-debug').selectOption('1');

		// The suggested proposal suits a connection.
		await tab('Proposals');
		await page.getByTestId('strongswan-proposals-add').click();
		await page.getByTestId('strongswan-proposals-name').fill('ike_lab');
		await done('proposals');
		// A cipher without its own integrity check gets a hash, one with it drops the hash.
		await page.getByTestId('strongswan-proposals-add').click();
		await page.getByTestId('strongswan-proposals-name').fill('esp_lab');
		await page.getByTestId('strongswan-proposal-use').selectOption('1');
		await page.getByTestId('strongswan-proposal-encryption').selectOption('aes256');
		await expect(page.getByTestId('strongswan-proposal-hash')).toHaveValue('sha256');
		await page.getByTestId('strongswan-proposal-encryption').selectOption('aes256gcm128');
		await expect(page.getByTestId('strongswan-proposal-hash')).toHaveCount(0);
		await done('proposals');

		await tab('Tunnels');
		await page.getByTestId('strongswan-tunnels-add').click();
		await page.getByTestId('strongswan-tunnels-name').fill('lab_lan');
		await page
			.getByTestId('strongswan-tunnel-local')
			.getByRole('textbox')
			.last()
			.fill('192.168.1.0/24');
		await page
			.getByTestId('strongswan-tunnel-remote')
			.getByRole('textbox')
			.last()
			.fill('10.77.0.0/24');
		await page
			.getByTestId('strongswan-tunnel-proposals')
			.getByRole('checkbox', { name: /^esp_lab/ })
			.check();
		await page.getByTestId('strongswan-tunnel-start').selectOption('start');
		await done('tunnels');

		await tab('Connections');
		await page.getByTestId('strongswan-remotes-add').click();
		await page.getByTestId('strongswan-remotes-name').fill('lab_hq');
		await page.getByTestId('strongswan-remote-gateway').fill('198.18.50.2');
		await page.getByTestId('strongswan-remote-local-id').fill('router.example.org');
		await page.getByTestId('strongswan-remote-remote-id').fill('hq.example.org');
		await expect(page.getByTestId('strongswan-remote-key')).toHaveAttribute('type', 'password');
		// The rest of this key would be lost in swanctl.conf.
		await page.getByTestId('strongswan-remote-key').fill('abc#def');
		await page.getByTestId('strongswan-remotes-done').click();
		await expect(page.getByTestId('strongswan-remotes-editor')).toContainText(
			'do not work here',
		);
		await page.getByTestId('strongswan-remote-key').fill(KEY);
		await page
			.getByTestId('strongswan-remote-tunnels')
			.getByRole('checkbox', { name: /^lab_lan/ })
			.check();
		await page
			.getByTestId('strongswan-remote-proposals')
			.getByRole('checkbox', { name: /^ike_lab/ })
			.check();
		await done('remotes');
		expect(await ssh('cat /etc/config/ipsec')).not.toContain('lab_hq');

		// The rest of the UI keeps what a connection uses.
		await tab('Tunnels');
		await page
			.locator('[data-section="lab_lan"]')
			.getByRole('button', { name: /^Delete/ })
			.click();
		await expect(page.getByText('A connection or tunnel uses this entry')).toBeVisible();
		await page.keyboard.press('Escape');

		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		const saved = await rpc.uci.getAll('ipsec');
		expect(saved.lab_hq).toMatchObject({ gateway: '198.18.50.2', tunnel: ['lab_lan'] });
		expect(saved.nuci_kept).toMatchObject({ nuci_unknown: 'preserve', enabled: '0' });

		await idle();
		if (!(await status()).running) await page.getByTestId('strongswan-start').click();
		await expect
			.poll(async () => (await status()).sas.map((sa) => [sa.name, sa.state]), {
				timeout: slow(60000),
			})
			.toEqual([['lab_hq', 'ESTABLISHED']]);

		await tab('Status');
		await expect(page.getByTestId('strongswan-sa-lab_hq')).toContainText('Connected', {
			timeout: slow(20000),
		});
		await expect(page.getByTestId('strongswan-children')).toContainText('10.77.0.0/24');

		// Traffic really passes through the tunnel. The peer has a route back over the link.
		await ssh('ip netns exec nuciswan ip route add 192.168.1.0/24 via 198.18.50.1 || true');
		expect(await ssh('ping -c 3 -W 2 -I 192.168.1.1 10.77.0.1')).toContain(
			'3 packets received',
		);
		await expect
			.poll(async () => (await status()).sas[0]?.children[0]?.bytes_in ?? 0, {
				timeout: slow(20000),
			})
			.toBeGreaterThan(0);

		// The key stays out of the status, the log and other users' reach.
		expect(JSON.stringify(await status())).not.toContain('nuci-lab-only');
		expect(await ssh('logread')).not.toContain('nuci-lab-only');
		expect(await ssh('ls -ld /var/swanctl')).toMatch(/^drwx------ /);
		await tab('Connections');
		await expect(page.locator('body')).not.toContainText('nuci-lab-only');

		await page.getByTestId('strongswan-stop').click();
		await expect(page.getByTestId('strongswan-start')).toBeEnabled({ timeout: slow(30000) });
		expect((await status()).running).toBe(false);
	} finally {
		await ssh(PEER_DOWN);
		await ssh(`/etc/init.d/swanctl stop >/dev/null 2>&1
cat > /etc/config/ipsec <<'EOF_UCI'
${original.replace(/\n$/, '')}
EOF_UCI
chmod 600 /etc/config/ipsec
${initial.running ? '/etc/init.d/swanctl start >/dev/null 2>&1' : 'true'}
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'strongswan-swanctl',
	route: 'network/strongswan-swanctl',
	username: 'nuciswanview',
	ready: 'strongswan-ready',
	readonlyControls: ['strongswan-start', 'strongswan-stop', 'strongswan-remotes-add'],
	control: {
		object: 'nuci.strongswan-swanctl',
		method: 'service',
		args: { action: 'start' },
	},
});
