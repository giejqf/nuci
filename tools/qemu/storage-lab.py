#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Disposable ARM lab copy with an isolated SCSI disk; primary lab is resumed."""
import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import time

REPO = Path(__file__).resolve().parents[2]


def monitor(path, command):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(10)
        connection.connect(str(path))
        def receive():
            data = b''
            while not data.endswith(b'(qemu) '):
                chunk = connection.recv(65536)
                if not chunk:
                    break
                data += chunk
            return data.decode(errors='replace')
        receive()
        connection.sendall((command + '\n').encode())
        result = receive()
        if 'Error:' in result:
            raise RuntimeError('QEMU monitor rejected ' + command.split()[0])
        return result


def port_open(port):
    with socket.socket() as probe:
        probe.settimeout(0.2)
        return probe.connect_ex(('127.0.0.1', port)) == 0


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default='arm')
    parser.add_argument('--directory', default='/tmp/nuci-storage-lab')
    parser.add_argument('--usb', action='store_true', help='Add a private xHCI controller for USB trigger tests')
    parser.add_argument('--http-port', type=int, default=8081)
    parser.add_argument('--ssh-port', type=int, default=2223)
    options = parser.parse_args()
    if not options.source.replace('-', '').replace('_', '').isalnum():
        raise ValueError('Invalid source lab name')
    if port_open(options.http_port) or port_open(options.ssh_port):
        raise RuntimeError('Storage lab ports are already in use')
    base = Path(options.directory)
    base.mkdir(mode=0o700)
    process = None
    log = None
    try:
        source = REPO / 'tools/qemu/run' / (options.source + '.qcow2')
        main_monitor = source.with_suffix('.mon')
        info = json.loads(subprocess.check_output(['qemu-img', 'info', '-U', '--output=json', str(source)]))
        subprocess.run(['bash', '-c', '. tools/qemu/common.sh\nlab_ssh sync'], cwd=REPO, check=True, stdout=subprocess.DEVNULL)
        paused = time.monotonic()
        monitor(main_monitor, 'stop')
        try:
            subprocess.run(['cp', '--reflink=auto', str(source), str(base / 'root.qcow2')], check=True)
        finally:
            monitor(main_monitor, 'cont')
        print('Primary lab resumed after %.2f seconds; copied disk is isolated.' % (time.monotonic() - paused), flush=True)
        backing = info.get('full-backing-filename')
        if backing:
            subprocess.run(['qemu-img', 'rebase', '-u', '-f', 'qcow2', '-F', info.get('backing-filename-format', 'raw'), '-b', backing, str(base / 'root.qcow2')], check=True)
        subprocess.run(['qemu-img', 'create', '-f', 'raw', str(base / 'disk.raw'), '16M'], check=True, stdout=subprocess.DEVNULL)
        command = [
            'qemu-system-aarch64', '-M', 'virt', '-accel', 'kvm', '-cpu', 'host', '-smp', '2', '-m', '512', '-display', 'none',
            '-bios', os.environ.get('NUCI_AARCH64_FW', '/usr/share/qemu-efi-aarch64/QEMU_EFI.fd'),
            '-drive', 'file=%s,format=qcow2,if=virtio' % (base / 'root.qcow2'),
            '-nic', 'user,model=virtio-net-pci,net=192.168.1.0/24,host=192.168.1.2,dhcpstart=192.168.1.100,hostfwd=tcp:127.0.0.1:%d-192.168.1.1:80,hostfwd=tcp:127.0.0.1:%d-192.168.1.1:22' % (options.http_port, options.ssh_port),
            '-nic', 'user,model=virtio-net-pci',
            '-device', 'virtio-scsi-pci,id=nuci-storage-scsi',
            '-drive', 'file=%s,format=raw,if=none,id=nuci-storage-drive' % (base / 'disk.raw'),
            '-device', 'scsi-hd,id=nuci-storage-disk,drive=nuci-storage-drive,bus=nuci-storage-scsi.0,rotation_rate=7200,serial=NUCI_STORAGE_TEST',
            '-monitor', 'unix:%s,server,nowait' % (base / 'monitor'),
            '-serial', 'file:%s' % (base / 'serial.log'),
            '-trace', 'enable=scsi_disk_new_request,file=%s' % (base / 'scsi.log'),
            '-no-reboot',
        ]
        if options.usb:
            command.extend(['-device', 'qemu-xhci,id=nuci-usb-controller,p2=4,p3=4'])
        log = open(base / 'qemu.log', 'wb')
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
        (base / 'pid').write_text(str(process.pid))
        for _ in range(180):
            if process.poll() is not None:
                raise RuntimeError('Storage VM exited; check its QEMU log')
            if port_open(options.ssh_port) and port_open(options.http_port):
                print('Storage VM forwarding ready: SSH %d, HTTP %d; files %s' % (options.ssh_port, options.http_port, base), flush=True)
                break
            time.sleep(0.5)
        else:
            raise RuntimeError('Storage VM did not open its forwarded ports')
        process.wait()
    finally:
        if process and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        if log:
            log.close()
        shutil.rmtree(base)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    run()
