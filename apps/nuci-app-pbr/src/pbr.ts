// SPDX-License-Identifier: Apache-2.0
// What pbr 1.2.4 accepts in its options. One value nft cannot parse makes it
// refuse the whole generated ruleset, so the page is as strict as pbr.

import { validators, type Validator } from '@nuci/ui';

/** pbr splits lists at spaces; it also turns , ; { } into spaces. */
export const tokens = (v: string): string[] => v.split(/[\s,;{}]+/).filter(Boolean);

const DOMAIN = /^([a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?$/i;
const MAC = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
const DEVICE = /^@[A-Za-z0-9_.-]{1,15}$/;
const URL_LIST = /^(https?|ftp|file):\/\/[A-Za-z0-9_.~%/?&=:@+-]+$/;

function address(value: string, device: boolean): boolean {
	const v = value.replace(/^!/, '');
	if (URL_LIST.test(v)) return !value.startsWith('!');
	if (device && DEVICE.test(v)) return true;
	if (device && MAC.test(v)) return true;
	if (v.includes(':') || /^[0-9.]+(\/.*)?$/.test(v)) return validators.ipOrCidr(v) === null;
	return DOMAIN.test(v);
}
const list =
	(ok: (v: string) => boolean, message: string): Validator =>
	(v) =>
		tokens(v).every(ok) ? null : message;

/** Addresses, networks, MAC addresses, @devices and host names. */
export const sources = list((v) => address(v, true), 'pbr.src_invalid');
/** Addresses, networks and domain names. */
export const destinations = list((v) => address(v, false), 'pbr.dest_invalid');

/** Ports and ranges; a "!" in front of the list negates all of it. */
export const ports: Validator = (v) =>
	tokens(v.trim().replace(/^!/, '')).every((x) => {
		const m = /^([0-9]{1,5})(?:-([0-9]{1,5}))?$/.exec(x);
		return !!m && Number(m[2] ?? m[1]) <= 65535 && Number(m[1]) <= Number(m[2] ?? m[1]);
	})
		? null
		: 'pbr.ports_invalid';

/** A DNS server address, or an interface whose DNS servers are used. */
export const dnsTarget = (interfaces: string[]): Validator =>
	list(
		(v) => validators.ipaddr(v) === null || (v !== 'ignore' && interfaces.includes(v)),
		'pbr.dns_invalid',
	);

export const interfaceName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_.-]{1,64}$/.test(v) ? null : 'pbr.iface_invalid';
export const deviceName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_.-]{1,15}$/.test(v) ? null : 'pbr.device_invalid';
/** Packet marks: pbr takes exactly eight digits and adds the 0x itself. */
export const mark: Validator = (v) =>
	v === '' || /^[0-9a-f]{8}$/i.test(v) ? null : 'pbr.hex_invalid';

/** Protocols nft can match a port of; any other one pbr refuses or ignores. */
export const PORT_PROTOCOLS = ['tcp', 'udp', 'sctp', 'dccp', 'udplite'];

/** What to tell about the protocol of a policy: a catalog key or null. */
export function protocolHint(proto: string, hasPorts: boolean): string | null {
	const names = tokens(proto.toLowerCase()).filter((p) => p !== 'all' && p !== 'auto');
	if (!names.length) return null;
	if (names.some((p) => !PORT_PROTOCOLS.includes(p))) return 'pbr.proto_portless';
	return hasPorts ? null : 'pbr.proto_needs_port';
}

/** Messages of a run that the catalogs explain. */
export const MESSAGES = new Set([
	'errorDefaultFw4ChainMissing',
	'errorDefaultFw4TableMissing',
	'errorDownloadUrl',
	'errorDownloadUrlNoHttps',
	'errorFailedReload',
	'errorFailedSetup',
	'errorFailedToResolve',
	'errorFileSchemaRequiresCurl',
	'errorIncompatibleUserFile',
	'errorInterfaceMarkOverflow',
	'errorInterfacePriorityExhausted',
	'errorNftMainFileInstall',
	'errorNftsetNameTooLong',
	'errorNoNft',
	'errorNoUplinkGateway',
	'errorNoUplinkInterface',
	'errorPolicyNoDns',
	'errorPolicyNoInterface',
	'errorPolicyNoSrcDest',
	'errorPolicyProcessInsertionFailed',
	'errorPolicyProcessInsertionFailedIpv4',
	'errorPolicyProcessMismatchFamily',
	'errorPolicyProcessNoInterfaceDns',
	'errorPolicyProcessNoIpv6',
	'errorPolicyProcessUnknownEntry',
	'errorPolicyProcessUnknownFwmark',
	'errorPolicyProcessUnknownProtocol',
	'errorPolicyProtoPortNotSupported',
	'errorPolicyUnknownChain',
	'errorPolicyUnknownInterface',
	'errorRequiredBinaryMissing',
	'errorServiceDisabled',
	'errorUserFileNoCurl',
	'errorUserFileNotFound',
	'errorUserFileRunning',
	'errorUserFileSyntax',
	'errorUserFileUnsafeNft',
	'warningDhcpLanForce',
	'warningIncompatibleDHCPOption6',
	'warningInterfaceRoutingUnknownGateway4',
	'warningInterfaceRoutingUnknownGateway6',
	'warningPolicyProtoNoPort',
	'warningPolicyProtoPortless',
	'warningResolverNotSupported',
	'warningTorUnsetChainNft',
	'warningTorUnsetDestPort',
	'warningTorUnsetProto',
	'warningTorUnsetSrcPort',
]);
