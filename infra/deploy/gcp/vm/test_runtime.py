import base64
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import alerts
import broker
import prepare


def config():
    return {
        'project': 'school-prod', 'domain': 'lazuli.fisklagarto.com.br',
        'emailFrom': 'test@school.invalid',
        'legacyBuckets': '', 'bucket': 'lazuli-prod-files-school-prod',
        'webAccount': 'lazuli-prod-runtime@school-prod.iam.gserviceaccount.com',
        'workerAccount': 'lazuli-prod-worker@school-prod.iam.gserviceaccount.com',
        'image': 'us-central1-docker.pkg.dev/school-prod/lazuli-prod/lazuli@sha256:' + 'a' * 64,
        'optionalSecrets': ['SENTRY_WORKER_DSN', 'OPENAI_API_KEY'],
    }


class Runtime(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        patcher = patch.object(prepare, 'RUN', self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    @patch.object(prepare, 'request', return_value={'payload': {'data': base64.b64encode(b'fake')}})
    @patch.object(prepare, 'delegated', return_value=('fake', 3600))
    def test_web_only_by_default(self, delegated, request):
        prepare.prepare(config(), 'web', '3')
        delegated.assert_called_once_with(config()['webAccount'])
        self.assertFalse((self.root / 'worker.json').exists())
        self.assertIn('WEB_ADDRESS=172.30.0.3\n', (self.root / 'compose.env').read_text())
        for role, host in [('worker', '2'), ('web', '4'), ('other', '2')]:
            with self.assertRaises(ValueError):
                prepare.prepare(config(), role, host)
        self.assertNotIn('172.30.1.2', broker.endpoints(config()))
        self.assertIn('trusted_proxies static 172.30.0.1/32\n', (self.root / 'Caddyfile').read_text())

    @patch.object(prepare, 'request', return_value={'payload': {'data': base64.b64encode(b'fake')}})
    @patch.object(prepare, 'delegated', return_value=('fake', 3600))
    def test_secret_boundaries(self, delegated, request):
        for role in ('web', 'worker'):
            # systemd gives each process an empty directory of its own.
            (self.root / 'server-ca.pem').unlink(missing_ok=True)
            prepare.prepare(config() | {'enableWorker': True}, role)
        web = json.loads((self.root / 'web.json').read_text())
        worker = json.loads((self.root / 'worker.json').read_text())
        self.assertIn('SENTRY_WORKER_DSN', worker)
        self.assertNotIn('SENTRY_WORKER_DSN', web)
        for key in ['OPENAI_API_KEY', 'GOOGLE_MAPS_BROWSER_KEY']:
            self.assertIn(key, web)
            self.assertNotIn(key, worker)
        self.assertFalse(any('MIGRATION_URL' in call.args[0] for call in request.call_args_list))

    @patch.object(prepare, 'request', return_value={'payload': {'data': base64.b64encode(b'fake')}})
    @patch.object(prepare, 'delegated', return_value=('fake', 3600))
    def test_staging_worker_only(self, delegated, request):
        c = config()
        del c['webAccount']
        c.update(environment='staging', enableWorker=True, domain='staging.' + c['domain'])
        for key in ('image', 'bucket', 'workerAccount'):
            c[key] = c[key].replace('lazuli-prod', 'lazuli-staging')
        with self.assertRaises(ValueError):
            prepare.prepare(c, 'web')
        prepare.prepare(c, 'worker')
        delegated.assert_called_once_with(c['workerAccount'])
        self.assertEqual(list(broker.endpoints(c)), ['172.30.1.2'])
        self.assertFalse((self.root / 'web.json').exists())
        compose = (self.root / 'compose.env').read_text()
        self.assertIn('WORKER_MEMORY=640m', compose)
        self.assertIn('WORKER_START_PERIOD=210s', compose)
        self.assertTrue((self.root / 'server-ca.pem').exists())
        worker = json.loads((self.root / 'worker.json').read_text())
        self.assertEqual(worker['HATCHET_CLIENT_NAMESPACE'], 'lazuli-staging')
        self.assertTrue(all('/secrets/lazuli-staging-' in call.args[0] for call in request.call_args_list))
        with self.assertRaises(ValueError):
            prepare.validate(c | {'image': config()['image']})
        with self.assertRaises(ValueError):
            prepare.validate(c | {'workerAccount': config()['workerAccount']})

    @patch.object(alerts, 'request')
    @patch.object(alerts, 'host_token', return_value='fake')
    def test_status_only(self, token, request):
        alerts.watch('school-prod', [b'bad', b'{"message":"Worker job completed"}',
                                     b'{"message":"Worker job failed","error":"private"}'])
        request.assert_called_once()
        payload = json.loads(request.call_args.args[2])
        self.assertEqual(payload['entries'], [{'severity': 'ERROR', 'textPayload': alerts.FAILED}])
        self.assertNotIn('private', str(payload))

    def test_invalid_settings(self):
        for invalid in [{'image': 'latest'}, {'enableWorker': 'false'},
                        {'workerAccount': config()['webAccount']}]:
            with self.assertRaises(ValueError):
                prepare.validate(config() | invalid)

    @patch.object(broker, 'delegated', side_effect=lambda account: (account, 1e12))
    def test_adc_boundaries(self, delegated):
        accounts = broker.endpoints(config() | {'enableWorker': True})
        token = '/computeMetadata/v1/instance/service-accounts/default/token'

        def resolve(ip, path=token, flavor='Google'):
            return broker.Handler.resolve(SimpleNamespace(
                server=SimpleNamespace(accounts=accounts), client_address=(ip, 1),
                path=path, headers={'Metadata-Flavor': flavor}))

        for ip, role in [('172.30.0.2', 'web'), ('172.30.0.3', 'web'), ('172.30.1.2', 'worker')]:
            status, body = resolve(ip, token + '?scopes=ignored')
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)['access_token'], config()[role + 'Account'])
            self.assertEqual(resolve(ip, flavor='')[0], 403)
            self.assertEqual(resolve(ip, token.replace('default', 'migration'))[0], 404)
            self.assertEqual(resolve(ip, token.replace('token', 'identity'))[0], 404)
        for ip in ('172.30.0.4', '172.30.1.3'):
            self.assertEqual(resolve(ip)[0], 403)
        self.assertEqual(delegated.call_count, 2)

    @patch.object(broker.time, 'time', return_value=1000)
    def test_renewal(self, clock):
        issue = Mock(side_effect=[('first', 2000), ('second', 2900)])
        get = broker.cache(issue)
        self.assertEqual(get(), ('first', 1000))
        self.assertEqual(get(), ('first', 1000))
        clock.return_value = 1750
        self.assertEqual(get(), ('second', 1150))
