"""Minimal ADC endpoints. No client-controlled account, URL or scope."""
import json
import threading
import time
import urllib.request
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

METADATA = 'http://169.254.169.254/computeMetadata/v1/instance/service-accounts/default/token'
NETWORKS = {'web': '172.30.0.', 'worker': '172.30.1.'}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, headers, data=None):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    req = urllib.request.Request(url, headers=headers, data=data)
    with opener.open(req, timeout=10) as response:
        return json.loads(response.read(131072))


def host_token():
    return request(METADATA, {'Metadata-Flavor': 'Google'})['access_token']


def delegated(account):
    before = time.time()
    response = request(
        'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + account + ':generateAccessToken',
        {'Authorization': 'Bearer ' + host_token(), 'Content-Type': 'application/json'},
        json.dumps({'scope': ['https://www.googleapis.com/auth/cloud-platform'], 'lifetime': '3600s'}).encode())
    return response['accessToken'], before + 3600


def cache(issue):
    lock = threading.Lock()
    token, expiry = None, 0

    def current():
        nonlocal token, expiry
        with lock:
            if expiry - time.time() < 300:
                token, expiry = issue()
            if expiry - time.time() < 30:
                raise ValueError('expired')
            return token, int(expiry - time.time())
    return current


def endpoints(config):
    accounts = {}
    if config.get('environment', 'prod') == 'prod':
        # Two websites run side by side while a release replaces the other.
        web = cache(partial(delegated, config['webAccount']))
        accounts |= {NETWORKS['web'] + host: web for host in ('2', '3')}
    if config.get('enableWorker') is True:
        accounts[NETWORKS['worker'] + '2'] = cache(partial(delegated, config['workerAccount']))
    return accounts


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        try:
            status, body = self.resolve()
        except Exception:
            status, body = 503, b''
        self.send_response(status)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Metadata-Flavor', 'Google')
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(body)

    def resolve(self):
        source = self.client_address[0]
        token_for = self.server.accounts.get(source)
        if not token_for or self.headers.get('Metadata-Flavor') != 'Google':
            return 403, b''
        if self.path.partition('?')[0] != '/computeMetadata/v1/instance/service-accounts/default/token':
            return 404, b''
        token, ttl = token_for()
        return 200, json.dumps({'access_token': token, 'expires_in': ttl, 'token_type': 'Bearer'}).encode()


if __name__ == '__main__':
    config = json.loads(Path('config.json').read_text())
    server = ThreadingHTTPServer((NETWORKS['web'] + '1', 8102), Handler)
    server.accounts = endpoints(config)
    server.serve_forever()
