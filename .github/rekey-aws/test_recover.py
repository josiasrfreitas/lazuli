"""Offline checks only. No tokens, real checkpoints, cloud or repository access."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import recover as r


class Recovery(unittest.TestCase):
    def setUp(self):
        self.files = {name: b"synthetic" for name in [r.META, *r.STATE.values()]}
        self.manifest = json.dumps([r.describe(k, v) for k, v in self.files.items()]).encode()
        self.digest = r.describe("manifest", self.manifest)["sha256"]
        self.files[r.MANIFEST] = self.manifest

    def test_manifest_is_pinned_and_sizes_are_checked(self):
        self.assertEqual(len(r.verify_inputs(self.files.get, self.digest)), 6)
        self.files[r.STATE["prod"]] = b"different"
        with self.assertRaises(ValueError):
            r.verify_inputs(self.files.get, self.digest)
        self.files[r.MANIFEST] += b" "
        with self.assertRaises(ValueError):
            r.verify_inputs(self.files.get, self.digest)

    def test_reject_unexpected_paths_even_in_approved_manifest(self):
        changed = self.manifest.replace(b".pulumi/meta.yaml", b"../other")
        self.files[r.MANIFEST] = changed
        with self.assertRaises(ValueError):
            r.verify_inputs(self.files.get, r.describe("manifest", changed)["sha256"])

    @patch.dict(os.environ, {"GCS_TOKEN": "test"})
    @patch.object(r.http.client, "HTTPSConnection")
    def test_create_only_and_no_redirect(self, connection):
        client = connection.return_value
        client.getresponse.return_value.status = 307
        with self.assertRaises(ValueError):
            r.transfer("gs://test/output", "folder/file", b"data")
        client.request.assert_called_once()
        method, url = client.request.call_args.args
        self.assertEqual(method, "POST")
        self.assertIn("ifGenerationMatch=0&name=output%2Ffolder%2Ffile", url)

    @patch.dict(os.environ, {"PULUMI_CONFIG_PASSPHRASE": "synthetic", "RUNNER_TEMP": "/example",
                             "GOOGLE_APPLICATION_CREDENTIALS": "/test", "AWS_PROFILE": "not-forwarded"})
    def test_only_new_manager_sees_probe_and_only_converted_files_leave(self):
        kms = "gcpkms://projects/test/locations/loc/keyRings/ring/cryptoKeys/key"

        def checkpoint(provider):
            return json.dumps({"checkpoint": {"stack": "organization/lazuli/shared", "latest": {
                "secrets_providers": provider, "resources": [{"urn": "example"}]}}}).encode()

        source = checkpoint({"type": "passphrase", "state": {"salt": "v1:demo"}})
        converted = checkpoint({"type": "cloud", "state": {"url": kms, "encryptedkey": "demo"}})
        config = ("secretsprovider: " + kms + "\nencryptedkey: demo\n").encode()

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "state/.pulumi/stacks/lazuli").mkdir(parents=True)
            (root / "project").mkdir()

            def simulate(args, **kwargs):
                self.assertTrue(kwargs["env"]["PULUMI_BACKEND_URL"].startswith("file://"))
                self.assertNotIn("AWS_PROFILE", kwargs["env"])
                path = root / "project" / r.CONFIG["shared"]
                if "change-secrets-provider" in args:
                    self.assertIn("PULUMI_CONFIG_PASSPHRASE", kwargs["env"])
                    (root / "state" / r.STATE["shared"]).write_bytes(converted)
                    path.write_bytes(config)
                else:
                    self.assertNotIn("PULUMI_CONFIG_PASSPHRASE", kwargs["env"])
                    path.write_bytes(b"changed by probe")

            with patch.object(r.subprocess, "run", side_effect=simulate):
                result = r.change(root, "shared", kms, source, b"encryptionsalt: v1:demo")
                self.assertEqual(result, {r.STATE["shared"]: converted, r.CONFIG["shared"]: config})
                with self.assertRaises(ValueError):
                    r.change(root, "shared", kms, source, b"encryptionsalt: mismatch")


if __name__ == "__main__":
    unittest.main()
