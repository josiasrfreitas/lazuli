"""Read local aggregate counters. Never log request, URL or label data."""
import json
import re
import time
import urllib.request
from pathlib import Path

from broker import host_token, request


def count_errors(metrics):
    counters = re.findall(
        rb'^caddy_http_request_duration_seconds_count\{[^}\n]*code="5\d\d"[^}\n]*\} (\S+)',
        metrics, re.MULTILINE)
    return sum(int(float(value)) for value in counters)


def report(project, unavailable):
    body = {
        'logName': f'projects/{project}/logs/lazuli-vm-web',
        'resource': {'type': 'global', 'labels': {'project_id': project}},
        'entries': [{'severity': 'ERROR', 'textPayload':
                    'Caddy metrics unavailable' if unavailable else 'Caddy HTTP 5xx'}],
    }
    request('https://logging.googleapis.com/v2/entries:write',
            {'Authorization': 'Bearer ' + host_token(), 'Content-Type': 'application/json'},
            json.dumps(body).encode())


def watch(project):
    previous = 0
    while True:
        try:
            with urllib.request.urlopen('http://127.0.0.1:9181/metrics', timeout=5) as response:
                metrics = response.read(4 * 1024 * 1024)
            if b'caddy_http_' not in metrics:
                raise ValueError('Missing Caddy metrics')
            current = count_errors(metrics)
        except (OSError, ValueError):
            report(project, True)
        else:
            if current > previous or 0 < current < previous:
                report(project, False)
            previous = current
        time.sleep(60)


if __name__ == '__main__':
    watch(json.loads(Path('/opt/lazuli/config.json').read_text())['project'])
