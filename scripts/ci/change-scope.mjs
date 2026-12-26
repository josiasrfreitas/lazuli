// Decides whether a change can affect the application. CI skips the build and the application
// tests only when every changed file is infrastructure or documentation that the application,
// its tests and its image never read. Anything unknown runs everything.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const READ_BY_APPLICATION = [
  /^infra\/local\//,
  /^infra\/deploy\/gcp\/Caddyfile$/u,
  /^infra\/deploy\/(?:Dockerfile|(?:check-database|migrate)\.mjs|gcp\/[^/]+\.(?:sh|mjs))$/u,
  /^infra\/migration\/postgres\/admin\.mjs$/u,
];
const OUTSIDE_APPLICATION = [
  /^infra\//,
  /^docs\//,
  /^\.github\/workflows\/infra-[^/]+\.yml$/,
  /^(?!apps\/|packages\/)[^]*\.md$/,
];

export function affectsApplication(files) {
  if (files.length === 0) return true;
  return files.some(
    (file) =>
      READ_BY_APPLICATION.some((pattern) => pattern.test(file)) ||
      !OUTSIDE_APPLICATION.some((pattern) => pattern.test(file)),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = readFileSync(0, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  process.stdout.write(`app=${affectsApplication(files)}\n`);
}
