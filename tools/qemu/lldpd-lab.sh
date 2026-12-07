#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# An isolated native LLDP peer; no network/firewall UCI changes.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_LLDPD_SSH_PORT:-2223}"
case "${1:-}" in start|stop) ;; *) echo 'Usage: lldpd-lab.sh start|stop' >&2;exit 2 ;; esac
if [ "$1" = stop ];then
 lab_ssh 'sh -s' <<'NUCI_LLDP_STOP'
set -eu
home=/tmp/nuci-lldpd-lab
[ -d "$home" ] || exit 0
if [ -f "$home/launcher.pid" ];then start-stop-daemon -K -p "$home/launcher.pid" -x /usr/sbin/lldpd >/dev/null 2>&1 || true;fi
n=0
while [ -n "$(ip netns pids nuci-lld-right)" ];do n=$((n+1));[ "$n" -le 15 ] || exit 1;sleep 1;done
ip netns del nuci-lld-right
ip link del nuci-lld-left 2>/dev/null || true
rm -rf "$home"
echo 'Owned LLDP peer, namespace, link, addresses and files removed'
NUCI_LLDP_STOP
 exit 0
fi
lab_ssh 'sh -s' <<'NUCI_LLDP_START'
set -eu
umask 077
home=/tmp/nuci-lldpd-lab
[ ! -e "$home" ]
[ ! -e /sys/class/net/nuci-lld-left ]
! ip netns list | grep -q '^nuci-lld-right'
mkdir -m 700 "$home"
cat > "$home/peer.conf" <<'CONF'
configure system hostname "NuCI LLDP Peer"
configure system description "Isolated native LLDP peer"
configure lldp tx-interval 1
configure lldp portidsubtype ifname
CONF
ip netns add nuci-lld-right
ip link add nuci-lld-left type veth peer name nuci-lld-right
ip link set nuci-lld-right netns nuci-lld-right
ip addr add 198.18.244.1/30 dev nuci-lld-left
ip link set nuci-lld-left up
ip -n nuci-lld-right link set lo up
ip -n nuci-lld-right addr add 198.18.244.2/30 dev nuci-lld-right
ip -n nuci-lld-right link set nuci-lld-right up
ip netns exec nuci-lld-right start-stop-daemon -S -b -m -p "$home/launcher.pid" -x /usr/sbin/lldpd -- -d -p "$home/peer.pid" -u "$home/peer.socket" -I nuci-lld-right -C nuci-lld-right -M 4 -O "$home/peer.conf"
n=0
while [ ! -S "$home/peer.socket" ];do n=$((n+1));[ "$n" -le 20 ] || exit 1;sleep 1;done
ip netns exec nuci-lld-right lldpcli -u "$home/peer.socket" -f json0 show chassis > "$home/chassis.json"
grep -q 'NuCI LLDP Peer' "$home/chassis.json"
echo 'LLDP lab ready: native peer advertising over an isolated veth pair'
NUCI_LLDP_START
