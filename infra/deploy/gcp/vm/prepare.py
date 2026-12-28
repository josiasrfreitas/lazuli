"""Run as root before starting Compose. Only the bind-mounted files leave /run."""
import base64
import ipaddress
import json
import re
import sys
from pathlib import Path

from broker import NETWORKS, delegated, request

RUN = Path('/run/lazuli')
COMMON = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'RESEND_API_KEY', 'HATCHET_CLIENT_TOKEN']


def validate(config):
    project = config['project']
    if not re.fullmatch('[a-z][a-z0-9-]{4,28}[a-z0-9]', project):
        raise ValueError('Invalid project')
    stage = config.get('environment', 'prod')
    if stage not in ('prod', 'staging'):
        raise ValueError('Invalid environment')
    prefix = f'us-central1-docker.pkg.dev/{project}/lazuli-{stage}/lazuli@sha256:'
    if not re.fullmatch(re.escape(prefix) + '[0-9a-f]{64}', config['image']):
        raise ValueError('Expected immutable environment image')
    staging = stage == 'staging'
    domain = ('staging.' if staging else '') + 'lazuli.fisklagarto.com.br'
    if (config['domain'] != domain
            or config['bucket'] != f'lazuli-{stage}-files-{project}'
            or config.get('webAccount') != (None if staging else f'lazuli-prod-runtime@{project}.iam.gserviceaccount.com')
            or (staging and config.get('enableWorker') is not True)
            or config['workerAccount'] != f'lazuli-{stage}-worker@{project}.iam.gserviceaccount.com'
            or type(config.get('enableWorker', False)) is not bool):
        raise ValueError('Invalid runtime config')
    if not staging:
        ipaddress.IPv4Address(config['loadBalancerIp'])


def prepare(config):
    validate(config)
    project = config['project']
    stage = config.get('environment', 'prod')
    staging = stage == 'staging'
    origin = 'https://' + config['domain']
    settings = {
        'LAZULI_ENV': stage, 'APP_URL': origin, 'BETTER_AUTH_URL': origin,
        'EMAIL_FROM': config['emailFrom'], 'HATCHET_CLIENT_NAMESPACE': 'lazuli-' + stage,
        'STORAGE_PROVIDER': 'gcs', 'GCS_BUCKET': config['bucket'],
        'GCS_LEGACY_BUCKETS': config['legacyBuckets'], 'GOOGLE_CLOUD_PROJECT': project,
        'METADATA_SERVER_DETECTION': 'assume-present', 'GCE_METADATA_HOST': NETWORKS['web'] + '1:8102',
    }

    def write(filename, value):
        path = RUN / filename
        path.write_text(value)
        path.chmod(0o444)

    if not staging:
        caddy = Path(__file__).with_name('Caddyfile').read_text()
        write('Caddyfile', caddy.replace('LOAD_BALANCER_IP', config['loadBalancerIp']))
    compose = 'IMAGE=' + config['image'] + '\n'
    if config.get('enableWorker'):
        compose += 'COMPOSE_PROFILES=worker\n'
    if staging:
        compose += 'WORKER_MEMORY=640m\nWORKER_START_PERIOD=210s\n'
    (RUN / 'compose.env').write_text(compose)
    for role in (['worker'] if staging else ['web', 'worker']):
        if role == 'worker' and not config.get('enableWorker'):
            continue
        token, _ = delegated(config[role + 'Account'])

        def secret(key):
            value = request(f'https://secretmanager.googleapis.com/v1/projects/{project}/secrets/'
                            f'lazuli-{stage}-{key}/versions/latest:access',
                            {'Authorization': 'Bearer ' + token})
            return base64.b64decode(value['payload']['data']).decode()

        env = settings | {key: secret(key) for key in COMMON}
        if staging or role == 'web':
            write('server-ca.pem', secret('SERVER_CA'))
        if role == 'web':
            env.update(PORT='8181', GOOGLE_CLOUD_QUOTA_PROJECT=project,
                       GOOGLE_MAPS_BROWSER_KEY=secret('GOOGLE_MAPS_BROWSER_KEY'))
            optional = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY']
        else:
            env.update(IDENTITY_OCR_PROVIDER='vision', LAZULI_DB_POOL_MAX='2',
                       LAZULI_WORKER_READY_FILE='/tmp/lazuli-worker-ready')
            optional = ['SENTRY_WORKER_DSN']
        for key in optional:
            if key in config['optionalSecrets']:
                env[key] = secret(key)
        write(role + '.json', json.dumps(env))


if __name__ == '__main__':
    config = json.loads(Path('config.json').read_text())
    if sys.argv[1:] == ['image']:
        validate(config)
        print(config['image'])
    else:
        prepare(config)
