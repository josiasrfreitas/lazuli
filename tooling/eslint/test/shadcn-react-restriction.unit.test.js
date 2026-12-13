import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const repositoryRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const restrictedGroup = ["@shadcn/react", "@shadcn/react/*"];

function readConfig(relativePath) {
  return JSON.parse(readFileSync(path.join(repositoryRoot, relativePath), "utf8"));
}

function hasShadcnReactPattern(rule) {
  const patterns = rule?.[1]?.patterns ?? [];
  return patterns.some((pattern) =>
    restrictedGroup.every((entry) => pattern.group.includes(entry)),
  );
}

// A package config replaces the base `no-restricted-imports` options instead of merging them, so
// each one must repeat the `@shadcn/react` pattern of decision 0029.
describe("@shadcn/react restriction (decision 0029)", () => {
  it("is part of every no-restricted-imports configuration", () => {
    const configs = [
      "tooling/eslint/base.json",
      ...globSync("{apps,packages}/*/.oxlintrc.json", { cwd: repositoryRoot }),
    ];
    const withRule = configs.filter(
      (config) => readConfig(config).rules?.["no-restricted-imports"] !== undefined,
    );
    assert.ok(withRule.length > 1);
    for (const config of withRule)
      assert.ok(
        hasShadcnReactPattern(readConfig(config).rules["no-restricted-imports"]),
        `${config} must restrict @shadcn/react`,
      );
  });

  it("is lifted only for the message scroller", () => {
    const exceptions = (readConfig("packages/ui/.oxlintrc.json").overrides ?? []).filter(
      (override) =>
        override.rules?.["no-restricted-imports"] !== undefined &&
        !hasShadcnReactPattern(override.rules["no-restricted-imports"]),
    );
    assert.deepEqual(
      exceptions.map((override) => override.files),
      [["src/components/message-scroller.tsx"]],
    );
  });
});
