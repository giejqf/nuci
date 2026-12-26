#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Owns an isolated local peer namespace; never touches LAN/WAN configuration.
set -euo pipefail
source "$(dirname "$0")/common.sh"
NUCI_SSH_PORT="${NUCI_LIBRESWAN_SSH_PORT:-2223}"
case "${1:-}" in start|stop) ;; *) echo 'Usage: libreswan-lab.sh start|stop' >&2; exit 2 ;; esac
if [ "$1" = stop ];then
 lab_ssh 'sh -s' <<'STOP'
set -eu
home=/tmp/nuci-libreswan-lab
[ -d "$home" ] || exit 0
if [ -e "$home/right/pluto.ctl" ];then ip netns exec nuci-lsw-right /usr/libexec/ipsec/whack --rundir "$home/right" --shutdown >/dev/null 2>&1 || true;fi
sleep 1
ip netns del nuci-lsw-right
ip link del nuci-lsw-left 2>/dev/null || true
ip addr del 198.18.241.1/32 dev lo 2>/dev/null || true
ip route del 198.18.242.1/32 2>/dev/null || true
rm -rf "$home"
echo 'Owned Libreswan peer, namespace, links, addresses and files removed'
STOP
 exit 0
fi
lab_ssh 'sh -s' <<'START'
set -eu
umask 077
home=/tmp/nuci-libreswan-lab
[ ! -e "$home" ]
[ ! -e /sys/class/net/nuci-lsw-left ]
! ip netns list | grep -q '^nuci-lsw-right'
mkdir -m 700 "$home" "$home/right" "$home/nss"
certutil -N -d "sql:$home/nss" --empty-password
cat > "$home/peer.conf" <<'CONF'
config setup
 plutodebug=none
 uniqueids=no
conn nuci_peer
 auto=add
 authby=secret
 ikev2=yes
 left=198.18.240.2
 leftid=@nuci-right
 leftsubnets={198.18.242.1/32}
 right=198.18.240.1
 rightid=@nuci-left
 rightsubnets={198.18.241.1/32}
 rekey=no
 ike=aes128-sha256;modp2048
 phase2alg=aes128-sha256-modp2048
CONF
cat > "$home/peer.secrets" <<'KEY'
@nuci-left @nuci-right : PSK "nuci-lab-ipsec-key-not-for-production"
KEY
chmod 600 "$home/peer.conf" "$home/peer.secrets"
ip netns add nuci-lsw-right
ip link add nuci-lsw-left type veth peer name nuci-lsw-right
ip link set nuci-lsw-right netns nuci-lsw-right
ip addr add 198.18.240.1/30 dev nuci-lsw-left
ip link set nuci-lsw-left up
ip addr add 198.18.241.1/32 dev lo
ip route add 198.18.242.1/32 via 198.18.240.2 dev nuci-lsw-left
ip -n nuci-lsw-right link set lo up
ip -n nuci-lsw-right addr add 198.18.240.2/30 dev nuci-lsw-right
ip -n nuci-lsw-right addr add 198.18.242.1/32 dev lo
ip -n nuci-lsw-right link set nuci-lsw-right up
ip -n nuci-lsw-right route add 198.18.241.1/32 via 198.18.240.1 dev nuci-lsw-right
ip netns exec nuci-lsw-right start-stop-daemon -S -b -m -p "$home/peer.pid" -x /usr/libexec/ipsec/pluto -- --nofork --config "$home/peer.conf" --secretsfile "$home/peer.secrets" --rundir "$home/right" --nssdir "$home/nss" >/dev/null 2>&1
n=0
while [ ! -S "$home/right/pluto.ctl" ];do n=$((n+1));[ "$n" -le 20 ] || exit 1;sleep 1;done
# The socket exists before pluto has loaded the connection.
n=0
until ip netns exec nuci-lsw-right /usr/libexec/ipsec/whack --rundir "$home/right" --status > "$home/peer.status" && grep -q nuci_peer "$home/peer.status";do n=$((n+1));[ "$n" -le 20 ] || exit 1;sleep 1;done
echo 'Libreswan lab ready: isolated native IKEv2 peer and host selectors'
START
