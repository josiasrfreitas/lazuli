"""One-time conversion of archived copies only. No project program or AWS credentials."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import quote

STACKS = ("automation", "billing", "prod", "shared", "staging")
META = ".pulumi/meta.yaml"
STATE = {s: f".pulumi/stacks/lazuli/{s}.json" for s in STACKS}
CONFIG = {s: f"Pulumi.{s}.yaml" for s in STACKS}
MANIFEST = "manifest.json"


def require(ok):
    if not ok:
        raise ValueError("Validation failed")


def describe(name, data):
    return {"key": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def transfer(prefix, name, data=None):
    bucket, path = prefix.removeprefix("gs://").split("/", 1)
    key = quote(path + "/" + name, safe="")
    conn = http.client.HTTPSConnection("storage.googleapis.com", timeout=30)
    headers = {"Authorization": "Bearer " + os.environ["GCS_TOKEN"]}
    try:
        if data is None:
            conn.request("GET", f"/storage/v1/b/{bucket}/o/{key}?alt=media", headers=headers)
        else:
            headers["Content-Type"] = "application/octet-stream"
            # Create only. Neither overwrite nor read-back permission is necessary.
            conn.request("POST", f"/upload/storage/v1/b/{bucket}/o?uploadType=media&ifGenerationMatch=0&name={key}",
                         body=data, headers=headers)
        response = conn.getresponse()
        require(response.status in (200, 201))
        return response.read()
    finally:
        conn.close()


def verify_inputs(fetch, digest):
    manifest = fetch(MANIFEST)
    require(hashlib.sha256(manifest).hexdigest() == digest)
    rows = json.loads(manifest)
    names = {META, *STATE.values()}
    require(len(rows) == len(names) and {row["key"] for row in rows} == names)
    files = {}
    for row in rows:
        data = fetch(row["key"])
        require(describe(row["key"], data) == row)
        files[row["key"]] = data
    return files


def inspect(data, stack):
    checkpoint = json.loads(data)["checkpoint"]
    require(checkpoint["stack"].split("/")[-1] == stack)
    latest = checkpoint["latest"]
    require(not latest.get("pending_operations"))
    return latest["secrets_providers"], sorted(r["urn"] for r in latest["resources"])


def change(root, stack, kms, source, yaml):
    project, backend = root / "project", root / "state"
    config = project / CONFIG[stack]
    saved = backend / STATE[stack]
    before, resources = inspect(source, stack)
    require(before["type"] == "passphrase")
    require(before["state"]["salt"].encode() in yaml)
    config.write_bytes(yaml)
    saved.write_bytes(source)
    env = {k: os.environ[k] for k in ("GOOGLE_APPLICATION_CREDENTIALS", "PATH")}
    env.update(HOME=str(root), PULUMI_HOME=str(root / "pulumi"), PULUMI_SKIP_UPDATE_CHECK="true",
               PULUMI_BACKEND_URL=backend.as_uri(), AWS_EC2_METADATA_DISABLED="true")
    cli = str(Path(os.environ["RUNNER_TEMP"]) / "pulumi/pulumi")

    def run(*args, password=False):
        settings = dict(env)
        if password:
            settings["PULUMI_CONFIG_PASSPHRASE"] = os.environ["PULUMI_CONFIG_PASSPHRASE"]
        subprocess.run([cli, *args, "--stack", stack, "--non-interactive"], cwd=project, env=settings,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       timeout=60, check=True)

    run("stack", "change-secrets-provider", kms, password=True)
    converted, settings = saved.read_bytes(), config.read_bytes()
    provider, after = inspect(converted, stack)
    require(after == resources and provider["type"] == "cloud")
    require(provider["state"]["url"] == kms and provider["state"]["encryptedkey"])
    require(kms.encode() in settings and b"encryptedkey:" in settings and b"encryptionsalt:" not in settings)
    require(settings.count(b"secure:") == yaml.count(b"secure:"))
    # Test the new secrets manager without the original passphrase. Never upload this test config.
    run("config", "set", "--secret", "recoveryProbe", "synthetic")
    return {STATE[stack]: converted, CONFIG[stack]: settings}


def recover():
    source, dest, kms = [os.environ["REKEY_" + key] for key in ("SOURCE", "DESTINATION", "KMS")]
    require(re.fullmatch(r"gs://[a-z0-9-]+/backups/aws-pulumi/[0-9TZ]+", source))
    require(re.fullmatch(r"gs://[a-z0-9-]+/backups/aws-pulumi-kms/[a-z0-9-]+", dest))
    require(source.split("/")[2] == dest.split("/")[2])
    require(re.fullmatch(r"gcpkms://projects/[a-z0-9-]+/locations/[a-z0-9-]+/keyRings/[a-z0-9-]+/cryptoKeys/[a-z0-9-]+", kms))
    require(os.environ["PULUMI_CONFIG_PASSPHRASE"] and os.environ["PULUMI_BILLING_CONFIG"])
    files = verify_inputs(lambda key: transfer(source, key), os.environ["REKEY_MANIFEST_SHA256"])
    output = {META: files[META]}
    # Keep all local state, backups and scratch configuration on the ephemeral runner.
    with tempfile.TemporaryDirectory(dir="/dev/shm") as tmp:
        root = Path(tmp)
        project = root / "project"
        project.mkdir()
        (project / "Pulumi.yaml").write_text("name: lazuli\nruntime: nodejs\n")
        (root / "state/.pulumi/stacks/lazuli").mkdir(parents=True)
        (root / "state" / META).write_bytes(files[META])
        for stack in STACKS:
            yaml = (os.environ["PULUMI_BILLING_CONFIG"].encode() if stack == "billing" else
                    (Path("infra/pulumi") / CONFIG[stack]).read_bytes())
            output.update(change(root, stack, kms, files[STATE[stack]], yaml))
        manifest = []
        for name, data in output.items():
            transfer(dest, name, data)
            manifest.append(describe(name, data))
        transfer(dest, MANIFEST, json.dumps(manifest).encode())


if __name__ == "__main__":
    os.umask(0o077)
    try:
        recover()
    except Exception:
        raise SystemExit("Archive recovery failed. Check inputs and permissions privately.")
    print("Re-encrypted all five copies. Verify the private archive independently.")
