import json
import unittest
from unittest.mock import patch

import http_errors


class HttpErrors(unittest.TestCase):
    def test_ignore_non_error_series(self):
        metrics = b"""
caddy_http_request_duration_seconds_count{code="200",method="GET"} 5
caddy_http_response_size_bytes_count{code="502",handler="subroute"} 8
caddy_http_request_duration_seconds_count{code="502",handler="subroute"} 2
caddy_http_request_duration_seconds_count{code="500",handler="subroute"} 1
"""
        self.assertEqual(http_errors.count_errors(metrics), 3)

    @patch.object(http_errors, 'request')
    @patch.object(http_errors, 'host_token', return_value='test')
    def test_send_status_only(self, token, request):
        http_errors.report('test', False)
        entry = json.loads(request.call_args.args[2])['entries']
        self.assertEqual(entry, [{'severity': 'ERROR', 'textPayload': 'Caddy HTTP 5xx'}])

    @patch.object(http_errors.time, 'sleep', side_effect=[None, None, None, StopIteration])
    @patch.object(http_errors, 'report')
    @patch.object(http_errors.urllib.request, 'urlopen')
    def test_report_increment_once_and_detect_unavailable(self, urlopen, report, sleep):
        counter = b'caddy_http_request_duration_seconds_count{code="500"} '
        urlopen.return_value.__enter__.return_value.read.side_effect = [
            counter + b'0', counter + b'1', counter + b'1', b'invalid'
        ]
        with self.assertRaises(StopIteration):
            http_errors.watch('test')
        self.assertEqual([call.args for call in report.call_args_list], [('test', False), ('test', True)])
