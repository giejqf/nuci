#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Generates only synthetic test PKI and starts a private loopback LNS/CUPS fixture.
set -euo pipefail
nuci_home="${NUCI_BASICSTATION_LAB:-/tmp/nuci-basicstation-lab}"
case "${1:-}" in
 prepare)
  [ ! -e "$nuci_home" ]
  umask 077
  mkdir -m 700 "$nuci_home"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=NuCI Basic Station test CA' -keyout "$nuci_home/ca.key" -out "$nuci_home/ca.crt" >/dev/null 2>&1
  openssl req -newkey rsa:2048 -nodes -subj '/CN=10.0.2.2' -keyout "$nuci_home/server.key" -out "$nuci_home/server.csr" >/dev/null 2>&1
  printf '%s\n' 'subjectAltName=IP:10.0.2.2,IP:127.0.0.1' 'extendedKeyUsage=serverAuth' > "$nuci_home/server.ext"
  openssl x509 -req -in "$nuci_home/server.csr" -CA "$nuci_home/ca.crt" -CAkey "$nuci_home/ca.key" -CAcreateserial -days 2 -extfile "$nuci_home/server.ext" -out "$nuci_home/server.crt" >/dev/null 2>&1
  openssl req -newkey rsa:2048 -nodes -subj '/CN=NuCI Basic Station synthetic client' -keyout "$nuci_home/client.key" -out "$nuci_home/client.csr" >/dev/null 2>&1
  printf '%s\n' 'extendedKeyUsage=clientAuth' > "$nuci_home/client.ext"
  openssl x509 -req -in "$nuci_home/client.csr" -CA "$nuci_home/ca.crt" -CAkey "$nuci_home/ca.key" -CAcreateserial -days 2 -extfile "$nuci_home/client.ext" -out "$nuci_home/client.crt" >/dev/null 2>&1
  echo 'Synthetic Basic Station PKI prepared'
  ;;
 serve)
  [ -f "$nuci_home/server.key" ]
  export NUCI_BASICSTATION_LAB="$nuci_home"
  exec node "$(dirname "$0")/basicstation-lns.mjs"
  ;;
 *) echo 'Usage: basicstation-lab.sh prepare|serve' >&2;exit 2 ;;
esac
