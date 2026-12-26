"""Offline XHTTP/H2 comparison; explicit binaries, loopback only, no root.

python3 tests/research/xhttp-h2.py --old /path/to/old/xray --new /path/to/new/xray
The same new server is used by both clients. Results are observations, not CI
performance thresholds. TLS is pinned, payloads checked, all children bounded.
"""
import argparse
import concurrent.futures
import hashlib
import http.client
import http.server
import json
import pathlib
import platform
import select
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from native_proxy_fixture import exact, terminate, resource as linux_resources

HOST = '127.0.0.1'
IDENTITY = '00000000-0000-4000-8000-000000000001'
FINGERPRINT = 'hellochrome_133'  # A fixed preset shared by both releases, not Chrome_Auto.
PAYLOAD = hashlib.sha256(b'FreedomGate isolated XHTTP benchmark').digest() * 65536
DIGEST = hashlib.sha256(PAYLOAD).hexdigest()
ROOT = pathlib.Path(__file__).resolve().parents[2]


def run(*args, **kwargs):
    return subprocess.run(args, check=True, capture_output=True, timeout=30, **kwargs).stdout


def listener():
    sock = socket.socket()
    sock.bind((HOST, 0))
    sock.listen(128)
    sock.settimeout(.2)
    return sock


def free_port():
    with listener() as sock:
        return sock.getsockname()[1]


def resources(child):
    if platform.system() == 'Linux':
        value = linux_resources(child)
        return value['rssKiB'], value['cpuSeconds']
    row = run('ps', '-o', 'rss=', '-o', 'time=', '-p', str(child.pid)).decode().split()
    parts = row[1].split(':')
    return int(row[0]), sum(float(v) * 60 ** i for i, v in enumerate(reversed(parts)))


class Origin(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass

    def do_GET(self):
        body = PAYLOAD if self.path != '/small' else b'fixture-ok'
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Connection', 'close')
        self.end_headers()
        try:
            self.wfile.write(body)
        except OSError:
            pass

    def do_POST(self):
        size = int(self.headers.get('Content-Length', '0'))
        assert size == len(PAYLOAD)
        self.connection.settimeout(10)
        body = self.rfile.read(size)
        digest = hashlib.sha256(body).hexdigest().encode()
        self.send_response(200)
        self.send_header('Content-Length', str(len(digest)))
        self.send_header('Connection', 'close')
        self.end_headers()
        try:
            self.wfile.write(digest)
        except OSError:
            pass


class Relay:
    """Count TLS transport connections without decrypting or changing H2."""
    def __init__(self, target):
        self.listener = listener()
        self.port = self.listener.getsockname()[1]
        self.target = target
        self.total = 0
        self.active = set()
        self.lock = threading.Lock()
        self.closed = threading.Event()
        self.blocked = threading.Event()
        self.thread = threading.Thread(target=self.accept, daemon=True)
        self.thread.start()

    def accept(self):
        while not self.closed.is_set():
            try:
                conn, _ = self.listener.accept()
                if self.blocked.is_set():
                    conn.close()
                    continue
                with self.lock:
                    self.total += 1
                    self.active.add(conn)
                threading.Thread(target=self.copy, args=(conn,), daemon=True).start()
            except socket.timeout:
                continue
            except OSError:
                return

    def copy(self, conn):
        try:
            with conn, socket.create_connection((HOST, self.target), timeout=3) as target:
                with self.lock:
                    self.active.add(target)
                try:
                    while not self.closed.is_set():
                        ready, _, _ = select.select([conn, target], [], [], .2)
                        for source in ready:
                            data = source.recv(65536)
                            if not data:
                                return
                            (target if source is conn else conn).sendall(data)
                finally:
                    with self.lock:
                        self.active.discard(target)
        except OSError:
            pass
        finally:
            with self.lock:
                self.active.discard(conn)

    def interrupt(self):
        self.blocked.set()
        with self.lock:
            for sock in self.active:
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

    def close(self):
        self.closed.set()
        self.listener.close()
        self.interrupt()
        self.thread.join(1)


def connect(proxy, origin):
    sock = socket.create_connection((HOST, proxy), timeout=10)
    try:
        sock.sendall(b'\x05\x01\x00')
        assert exact(sock, 2) == b'\x05\x00'
        sock.sendall(b'\x05\x01\x00\x01' + socket.inet_aton(HOST) + origin.to_bytes(2, 'big'))
        reply = exact(sock, 4)
        assert reply[1] == 0 and reply[3] in (1, 4)
        exact(sock, (4 if reply[3] == 1 else 16) + 2)
        return sock
    except BaseException:
        sock.close()
        raise


def request(proxy, origin, method='GET', small=False):
    start = time.monotonic()
    with connect(proxy, origin) as sock:
        path = '/small' if small else '/payload'
        body = PAYLOAD if method == 'POST' else b''
        sock.sendall((f'{method} {path} HTTP/1.1\r\nHost: fixture.test\r\nConnection: close\r\nContent-Length: {len(body)}\r\n\r\n').encode())
        if body:
            sock.sendall(body)
        response = http.client.HTTPResponse(sock)
        response.begin()
        assert response.status == 200
        body = response.read(len(PAYLOAD) + 1)
        assert body == (DIGEST.encode() if method == 'POST' else b'fixture-ok' if small else PAYLOAD)
    return time.monotonic() - start


def launch(binary, config, folder, name):
    path = folder / (name + '.json')
    path.write_text(json.dumps(config))
    path.chmod(0o600)
    log = (folder / (name + '.log')).open('wb')
    child = subprocess.Popen([binary, 'run', '-c', str(path)], stdout=log, stderr=log)
    log.close()
    try:
        for _ in range(100):
            if child.poll() is not None:
                raise RuntimeError('Native engine exited; see private fixture log: ' + name)
            try:
                with socket.create_connection((HOST, config['inbounds'][0]['port']), timeout=.1):
                    return child
            except OSError:
                time.sleep(.05)
        raise TimeoutError('Native listener not ready')
    except BaseException:
        terminate(child)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--old', required=True)
    parser.add_argument('--new', required=True)
    parser.add_argument('--rounds', type=int, default=3, choices=range(1, 11))
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    binaries = {key: str(pathlib.Path(getattr(args, key)).resolve()) for key in ('old', 'new')}
    versions = {key: run(binary, 'version').decode().splitlines()[0] for key, binary in binaries.items()}
    rows = []
    origin = http.server.ThreadingHTTPServer((HOST, 0), Origin)
    threading.Thread(target=origin.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix='fg-xhttp-h2-') as directory:
            folder = pathlib.Path(directory)
            run('openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', str(folder / 'key.pem'), '-out', str(folder / 'cert.pem'), '-days', '1', '-subj', '/CN=fixture.test', '-addext', 'subjectAltName=DNS:fixture.test')
            pin = hashlib.sha256(run('openssl', 'x509', '-in', str(folder / 'cert.pem'), '-outform', 'DER')).hexdigest()
            port = free_port()
            config = {
                'log': {'loglevel': 'error'},
                'inbounds': [{
                    'listen': HOST, 'port': port, 'protocol': 'vless',
                    'settings': {'clients': [{'id': IDENTITY}], 'decryption': 'none'},
                    'streamSettings': {
                        'network': 'xhttp', 'security': 'tls',
                        'tlsSettings': {'alpn': ['h2'], 'certificates': [{'certificateFile': str(folder / 'cert.pem'), 'keyFile': str(folder / 'key.pem')}]},
                        'xhttpSettings': {'path': '/fixture', 'host': 'fixture.test'},
                    },
                }],
                'routing': {'rules': [
                    {'type': 'field', 'ip': [HOST], 'port': str(origin.server_port), 'outboundTag': 'origin'},
                    {'type': 'field', 'network': 'tcp,udp', 'outboundTag': 'blocked'},
                ]},
            }
            # Explicit default-deny server, no public proxy even with stolen fixture credentials.
            config['outbounds'] = [{'tag': 'origin', 'protocol': 'freedom', 'settings': {'finalRules': [{'action': 'allow', 'ip': [HOST + '/32']}]}}, {'tag': 'blocked', 'protocol': 'blackhole'}]
            server = launch(binaries['new'], config, folder, 'server')
            try:
                for round_id in range(args.rounds):
                    variants = [('old', {}), ('new', {}), ('new', {'MaxReceiveBufferPerConnection': 1048576, 'MaxReceiveBufferPerStream': 262144})]
                    if round_id % 2:
                        variants.reverse()
                    for key, params in variants:
                        relay = Relay(port)
                        child = None
                        samples = []
                        stop = threading.Event()
                        sampler = None
                        try:
                            fields = {'server': HOST, 'port': str(relay.port), 'uuid': IDENTITY, 'network': 'xhttp', 'security': 'tls', 'sni': 'fixture.test', 'fingerprint': FINGERPRINT, 'alpn': 'h2', 'pinnedPeerCertSha256': pin, 'path': '/fixture', 'host': 'fixture.test'}
                            extra = {'h2Params': params} if params else {}
                            generated = json.loads(run('node', 'tests/xhttp-native-config.mjs', cwd=ROOT, input=json.dumps({'fields': fields, 'edits': {'xhttpExtra': json.dumps(extra)}, 'runtimeVersion': versions[key].split()[1]}).encode()))
                            generated['log'] = {'loglevel': 'error'}
                            child = launch(binaries[key], generated, folder, f'client-{round_id}-{key}-{bool(params)}')
                            before = resources(child)

                            def sample():
                                while not stop.wait(.1):
                                    try:
                                        samples.append(resources(child)[0])
                                    except (OSError, subprocess.SubprocessError):
                                        return

                            sampler = threading.Thread(target=sample, daemon=True)
                            sampler.start()
                            latencies = [request(generated['inbounds'][0]['port'], origin.server_port, small=True) for _ in range(24)]
                            start = time.monotonic()
                            with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
                                futures = [pool.submit(request, generated['inbounds'][0]['port'], origin.server_port, 'POST' if i % 2 else 'GET') for i in range(32)]
                                for future in futures:
                                    future.result(timeout=30)
                            transfer_seconds = time.monotonic() - start
                            slow = []
                            try:
                                for _ in range(16):
                                    sock = connect(generated['inbounds'][0]['port'], origin.server_port)
                                    slow.append(sock)
                                    sock.sendall(b'GET /payload HTTP/1.1\r\nHost: fixture.test\r\nConnection: close\r\n\r\n')
                                time.sleep(2)
                                stalled = resources(child)[0]
                            finally:
                                for sock in slow:
                                    sock.close()
                            time.sleep(2)
                            after = resources(child)
                            connections = relay.total
                            relay.interrupt()
                            failed = False
                            start = time.monotonic()
                            try:
                                request(generated['inbounds'][0]['port'], origin.server_port, small=True)
                            except (OSError, AssertionError, ValueError):
                                failed = True
                            assert failed, 'Unavailable transport unexpectedly reached origin'
                            failure_seconds = time.monotonic() - start
                            stop.set()
                            sampler.join(2)
                            relay.blocked.clear()
                            # Stop with an unfinished application request, not just an idle process.
                            pending = connect(generated['inbounds'][0]['port'], origin.server_port)
                            pending.sendall(b'GET /payload HTTP/1.1\r\nHost: fixture.test\r\n')
                            time.sleep(.1)
                            start = time.monotonic()
                            try:
                                terminate(child)
                                pending.settimeout(3)
                                assert pending.recv(1) == b'', 'Stopped client left an open connection'
                            finally:
                                pending.close()
                            stop_seconds = time.monotonic() - start
                            assert child.poll() is not None
                            row = {'round': round_id, 'client': key, 'h2Params': params, 'idleRssKiB': before[0], 'peakRssKiB': max(samples + [before[0], stalled, after[0]]), 'stalledRssKiB': stalled, 'retainedRssKiB': after[0], 'cpuSeconds': round(after[1] - before[1], 3), 'smallMedianMs': round(statistics.median(latencies) * 1000, 3), 'smallP95Ms': round(sorted(latencies)[22] * 1000, 3), 'transferMiB': 64, 'transferSeconds': round(transfer_seconds, 3), 'tlsConnections': connections, 'failureSeconds': round(failure_seconds, 3), 'stopSeconds': round(stop_seconds, 3), 'verifiedPayload': True, 'pendingClientClosed': True}
                            rows.append(row)
                            print(json.dumps(row), file=sys.stderr, flush=True)
                        finally:
                            stop.set()
                            terminate(child)
                            if sampler:
                                sampler.join(2)
                            relay.close()
                            if sys.exc_info()[0]:
                                for log in folder.glob('*.log'):
                                    print(log.name + ': ' + log.read_text(errors='replace')[-3000:], file=sys.stderr)
            finally:
                terminate(server)
    finally:
        origin.shutdown()
        origin.server_close()
    result = {'task': 'FG-XRAY-H2-20261226.1', 'platform': platform.platform(), 'versions': versions, 'binarySha256': {key: hashlib.sha256(pathlib.Path(binary).read_bytes()).hexdigest() for key, binary in binaries.items()}, 'server': 'new', 'fingerprint': FINGERPRINT, 'alpn': ['h2'], 'publicTraffic': False, 'productionChanged': False, 'rows': rows}
    pathlib.Path(args.output).write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    main()
