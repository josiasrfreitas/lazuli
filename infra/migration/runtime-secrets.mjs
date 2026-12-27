import { spawnSync } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

const [environment, mode, ...extra] = process.argv.slice(2);
if (
  !["staging", "prod"].includes(environment) ||
  !["--check", "--copy"].includes(mode) ||
  extra.length
)
  throw new Error("Use staging|prod and --check|--copy");
const project = "united-bebop-515312-q5";
const profile = "lazuli-migration";
const keys = ["BETTER_AUTH_SECRET", "HATCHET_CLIENT_TOKEN", "RESEND_API_KEY"];
if (environment === "prod") keys.push("OPENAI_API_KEY", "ANTHROPIC_API_KEY");

// Do not include subprocess output in errors. Values only cross process boundaries on pipes.
function run(command, args, input) {
  const result = spawnSync(command, args, { input, stdio: ["pipe", "pipe", "pipe"] });
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed; output withheld`);
  return result.stdout;
}
const aws = (...args) =>
  JSON.parse(
    run("aws", [
      ...args,
      "--profile",
      profile,
      "--region",
      "us-east-2",
      "--output",
      "json",
      "--no-cli-pager",
    ]),
  );
const gcloud = (...args) => run("gcloud", ["secrets", ...args, "--quiet", "--project", project]);
if (aws("sts", "get-caller-identity").Account !== "413781344359")
  throw new Error("Unexpected AWS account");
const prefix = `/lazuli/${environment}/runtime/`;
const parameters = aws(
  "ssm",
  "get-parameters",
  "--names",
  ...keys.map((key) => prefix + key),
  "--with-decryption",
).Parameters;
const plan = [];
for (const key of keys) {
  const parameter = parameters.find((p) => p.Name === prefix + key);
  if (!parameter && ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"].includes(key)) continue;
  if (parameter?.Type !== "SecureString" || !parameter.Value)
    throw new Error(`Missing secure parameter ${key}`);
  const secret = `lazuli-${environment}-${key}`;
  const source = Buffer.from(parameter.Value);
  const versions = JSON.parse(gcloud("versions", "list", secret, "--format=json"));
  if (versions.length) {
    verify(secret, source);
    console.log(secret, "already verified");
  } else plan.push({ secret, source });
}
function verify(secret, source) {
  const value = gcloud(
    "versions",
    "access",
    "latest",
    "--secret",
    secret,
    "--out-file=/dev/stdout",
  );
  if (value.length !== source.length || !timingSafeEqual(source, value))
    throw new Error(`Refusing to replace ${secret}`);
}
for (const { secret, source } of plan) {
  if (mode === "--check") {
    console.log(secret, "ready");
    continue;
  }
  run(
    "gcloud",
    ["secrets", "versions", "add", secret, "--data-file=-", "--quiet", "--project", project],
    source,
  );
  verify(secret, source);
  console.log(secret, "copied and verified");
}
