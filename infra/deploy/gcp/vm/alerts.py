"""Publish only fixed worker statuses. Never forward application log fields."""
import json
import sys
from pathlib import Path

from broker import host_token, request

LOG = 'lazuli-vm-worker'
FAILED = 'Worker job failed'
UNAVAILABLE = 'Worker unavailable'


def report(project, status):
    if status not in (FAILED, UNAVAILABLE):
        raise ValueError('Invalid status')
    body = {
        'logName': f'projects/{project}/logs/{LOG}',
        'resource': {'type': 'global', 'labels': {'project_id': project}},
        'entries': [{'severity': 'ERROR', 'textPayload': status}],
    }
    try:
        request('https://logging.googleapis.com/v2/entries:write',
                {'Authorization': 'Bearer ' + host_token(), 'Content-Type': 'application/json'},
                json.dumps(body).encode())
    except Exception:
        print('Worker alert delivery failed', file=sys.stderr)


def watch(project, stream):
    for line in stream:
        try:
            entry = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if isinstance(entry, dict) and entry.get('message') == FAILED:
            report(project, FAILED)


if __name__ == '__main__':
    config = json.loads(Path('config.json').read_text())
    if config.get('environment') == 'staging':
        LOG = 'lazuli-staging-vm-worker'
    if config.get('enableWorker') is True:
        if sys.argv[1:] == ['unavailable']:
            report(config['project'], UNAVAILABLE)
        else:
            watch(config['project'], sys.stdin.buffer)
