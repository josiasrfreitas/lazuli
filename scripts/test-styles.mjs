import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";

import {
  assertContrast,
  compositeColor,
  contrastRatio,
  getBlock,
  getDeclarations,
  resolveColor,
} from "./style-test-utils.mjs";
import { assertComponentContracts } from "./test-component-contracts.mjs";

const repositoryRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const colorTokenPath = "packages/ui/src/styles/tokens/color.css";
const teacherAreaTokenPath = "packages/ui/src/styles/tokens/area-teacher.css";
const teacherBaselinePath = "packages/ui/src/styles/tokens/area-teacher-baseline.css";
const typographyTokenPath = "packages/ui/src/styles/tokens/typography.css";
const scaleTokenPath = "packages/ui/src/styles/tokens/scale.css";
const effectsTokenPath = "packages/ui/src/styles/tokens/effects.css";
const tailwindBridgePath = "packages/ui/src/styles/tokens/tailwind-bridge.css";
const tokensStoryPath = "apps/storybook/src/foundations/tokens.stories.tsx";
const classNameUtilityPath = "packages/ui/src/lib/utils.ts";
const normalTextContrastMinimum = 4.5;
const nonTextContrastMinimum = 3;
const primaryForegroundRole = "primary-foreground";
const accentForegroundRole = "accent-foreground";
const destructiveForegroundRole = "destructive-foreground";
const mutedForegroundRole = "muted-foreground";
const interactiveHoverRole = "interactive-hover";
const successMutedRole = "success-muted";
const academicPanelSurfaceRole = "academic-panel-surface";
const successHoverOpacity = 0.9;
const successPressedOpacity = 0.8;
const revenueBarOpacity = 0.65;
const accentHoverRole = "accent-hover";
const accentActiveRole = "accent-active";
const semanticColorRoles = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-hover",
  "primary-active",
  primaryForegroundRole,
  "secondary",
  "secondary-foreground",
  "muted",
  mutedForegroundRole,
  "accent",
  accentHoverRole,
  accentActiveRole,
  accentForegroundRole,
  "destructive",
  "destructive-hover",
  "destructive-active",
  destructiveForegroundRole,
  "border",
  "border-strong",
  "input",
  "ring",
  "brand",
  "brand-foreground",
  "interactive",
  interactiveHoverRole,
  "interactive-active",
  "success",
  successMutedRole,
  "warning",
  "warning-muted",
  "info",
  "info-muted",
  "destructive-muted",
  "overlay",
];
const colorUtilities = [
  "bg-primary",
  "bg-primary-hover",
  "bg-primary-active",
  "text-primary-foreground",
  "bg-accent-hover",
  "bg-accent-active",
  "bg-destructive-hover",
  "bg-destructive-active",
  "text-interactive-hover",
  "text-interactive-active",
  "bg-brand",
  "text-brand-foreground",
  "text-interactive",
  "text-success",
  "bg-success-muted",
];
const typographyUtilities = [
  "font-body",
  "font-display",
  "font-numeric",
  "text-display",
  "text-h1",
  "text-h2",
  "text-h3",
  "text-body",
  "text-control",
  "text-caption",
  "text-micro",
  "tracking-label",
];
const scaleAndEffectsUtilities = [
  "p-4",
  "h-control-sm",
  "h-control-md",
  "h-control-lg",
  "rounded-sm",
  "rounded-md",
  "rounded-lg",
  "rounded-xl",
  "rounded-full",
  "shadow-sm",
  "shadow-md",
  "shadow-lg",
  "shadow-focus",
  "ease-standard",
  "duration-fast",
  "duration-base",
  "duration-slow",
  "opacity-disabled",
];
const sharedUtilities = [...colorUtilities, ...typographyUtilities, ...scaleAndEffectsUtilities];
const hostStyles = [
  { entry: "apps/web/src/app/globals.css", utility: "min-h-svh" },
  { entry: "apps/storybook/.storybook/globals.css", utility: "place-items-center" },
];

function assertUtility(stylesheet, utility) {
  assert.match(stylesheet, new RegExp(`\\.${utility}\\b`, "u"));
}

async function compileHostStyles(entry) {
  const entryPath = path.join(repositoryRoot, entry);
  const stylesheet = await readFile(entryPath, "utf8");
  const testSource = `\n@source inline("${sharedUtilities.join(" ")}");\n`;
  const result = await postcss([tailwindcss()]).process(`${stylesheet}${testSource}`, {
    from: entryPath,
  });

  return result.css;
}

async function assertHostStyles({ entry, utility }) {
  const stylesheet = await compileHostStyles(entry);

  assert.doesNotMatch(stylesheet, /@(apply|custom-variant|import|source|theme)\b/u);
  for (const utility of sharedUtilities) {
    assertUtility(stylesheet, utility);
  }
  assertUtility(stylesheet, utility);
}

async function assertHostEntrypointsAreImported() {
  const [layout, preview] = await Promise.all([
    readFile(path.join(repositoryRoot, "apps/web/src/app/layout.tsx"), "utf8"),
    readFile(path.join(repositoryRoot, "apps/storybook/.storybook/preview.tsx"), "utf8"),
  ]);

  assert.match(layout, /import "\.\/globals\.css";/u);
  assert.match(preview, /import "\.\/globals\.css";/u);
}

const [
  colorTokens,
  typographyTokens,
  scaleTokens,
  effectsTokens,
  tailwindBridge,
  globalStyles,
  storybookMain,
  storybookPreview,
  tokensStory,
  classNameUtility,
] = await Promise.all([
  readFile(path.join(repositoryRoot, colorTokenPath), "utf8"),
  readFile(path.join(repositoryRoot, typographyTokenPath), "utf8"),
  readFile(path.join(repositoryRoot, scaleTokenPath), "utf8"),
  readFile(path.join(repositoryRoot, effectsTokenPath), "utf8"),
  readFile(path.join(repositoryRoot, tailwindBridgePath), "utf8"),
  readFile(path.join(repositoryRoot, "packages/ui/src/styles/globals.css"), "utf8"),
  readFile(path.join(repositoryRoot, "apps/storybook/.storybook/main.ts"), "utf8"),
  readFile(path.join(repositoryRoot, "apps/storybook/.storybook/preview.tsx"), "utf8"),
  readFile(path.join(repositoryRoot, tokensStoryPath), "utf8"),
  readFile(path.join(repositoryRoot, classNameUtilityPath), "utf8"),
]);
const textContrastPairs = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  [mutedForegroundRole, "field"],
  ["field", "interactive"],
  ["field", interactiveHoverRole],
  [mutedForegroundRole, "card"],
  [mutedForegroundRole, "accent"],
  [mutedForegroundRole, accentHoverRole],
  [mutedForegroundRole, accentActiveRole],
  ["destructive", accentHoverRole],
  ["table-heading-foreground", "table-heading"],
  ["chart-gold", "card"],
  ["navigation-muted", "navigation"],
  ["navigation-foreground", "navigation-active"],
  ["academic-panel-foreground", academicPanelSurfaceRole],
  ["academic-panel-muted", academicPanelSurfaceRole],
  ["academic-panel-accent", academicPanelSurfaceRole],
  ["marquee-muted", "marquee"],
  ["marquee-foreground", "marquee"],
  ["lesson-regular-foreground", "lesson-regular-surface"],
  ["lesson-personalized-foreground", "lesson-personalized-surface"],
  ["appointment-foreground", "appointment-surface"],
  ["experimental-foreground", "experimental-surface"],
  ["popover-foreground", "popover"],
  [primaryForegroundRole, "primary"],
  [primaryForegroundRole, "primary-hover"],
  [primaryForegroundRole, "primary-active"],
  ["secondary-foreground", "secondary"],
  [mutedForegroundRole, "muted"],
  [accentForegroundRole, "accent"],
  [accentForegroundRole, accentHoverRole],
  [accentForegroundRole, accentActiveRole],
  [destructiveForegroundRole, "destructive"],
  [destructiveForegroundRole, "destructive-hover"],
  [destructiveForegroundRole, "destructive-active"],
  ["brand-foreground", "brand"],
  ["interactive", "background"],
  [interactiveHoverRole, "background"],
  ["interactive-active", "background"],
  ["success", successMutedRole],
  ["warning", "warning-muted"],
  ["info", "info-muted"],
  ["destructive", "destructive-muted"],
];
const referenceTokens = getDeclarations(colorTokens, ":root");
const lightTokens = new Map([
  ...referenceTokens,
  ...getDeclarations(colorTokens, ":root,\n.light"),
]);
const darkTokens = new Map([...lightTokens, ...getDeclarations(colorTokens, ".dark")]);

assert.match(getBlock(colorTokens, ":root,\n.light"), /color-scheme: light;/u);
assert.match(getBlock(colorTokens, ".dark"), /color-scheme: dark;/u);
for (const role of semanticColorRoles) {
  assert.ok(lightTokens.has(`--${role}`), `Missing light --${role} token.`);
  assert.ok(darkTokens.has(`--${role}`), `Missing dark --${role} token.`);
  assert.match(tailwindBridge, new RegExp(`--color-${role}: var\\(--${role}\\);`, "u"));
}
assert.match(colorTokens, /--lz-ref-/u);
assert.doesNotMatch(tailwindBridge, /--color-lz-ref-/u);

for (const [theme, tokens, expected] of [
  [
    "light",
    lightTokens,
    {
      background: "#f2f3f6",
      card: "#ffffff",
      foreground: "#14182b",
      primary: "#2740a8",
      interactive: "#2740a8",
      brand: "#2740a8",
      attention: "#a27810",
      warning: "#a85200",
      destructive: "#b3261e",
    },
  ],
  [
    "dark",
    darkTokens,
    {
      background: "#0b1026",
      [mutedForegroundRole]: "#a3abcb",
      foreground: "#e9ecf8",
      primary: "#8fa4ff",
      interactive: "#8fa4ff",
      brand: "#8fa4ff",
      attention: "#e2b84c",
      warning: "#ff8a24",
      destructive: "#f28b82",
    },
  ],
]) {
  for (const [token, color] of Object.entries(expected)) {
    assert.equal(resolveColor(tokens, token), color, `Unexpected ${theme} ${token} token.`);
  }

  for (const [foreground, background] of textContrastPairs) {
    assertContrast(tokens, { foreground, background, minimum: normalTextContrastMinimum });
  }
  // The double focus ring (background gap, then ring) must read against the page and against
  // filled controls, including a primary button whose fill may share the ring's hue. The second
  // usage ring is a mark.
  for (const [foreground, background] of [
    ["ring", "background"],
    ["background", "primary"],
    ["background", "destructive"],
    ["usage-alternate", "card"],
    ["usage-alternate", "popover"],
  ]) {
    assertContrast(tokens, { foreground, background, minimum: nonTextContrastMinimum });
  }
  const card = resolveColor(tokens, "card");
  const successInk = resolveColor(tokens, successMutedRole);
  const successFill = resolveColor(tokens, "success");
  for (const surface of [card, resolveColor(tokens, "popover")]) {
    for (const opacity of [successHoverOpacity, successPressedOpacity]) {
      assert.ok(
        contrastRatio(successInk, compositeColor(successFill, { backdrop: surface, opacity })) >=
          normalTextContrastMinimum,
        `${theme} success button over ${surface} at opacity ${opacity}`,
      );
    }
  }
  const bar = compositeColor(resolveColor(tokens, "info"), {
    backdrop: card,
    opacity: revenueBarOpacity,
  });
  assert.ok(contrastRatio(bar, card) >= nonTextContrastMinimum, `${theme} expected revenue bar`);
  for (const background of ["background", "card", "popover", "field", "accent", "muted"]) {
    for (const foreground of ["input", "ring"]) {
      assertContrast(tokens, { foreground, background, minimum: nonTextContrastMinimum });
    }
  }
}

// The public entrance keeps its own dark panel even inside a light document.
const loginStyles = await readFile(
  path.join(repositoryRoot, "apps/web/src/app/login/login-entrance.module.css"),
  "utf8",
);
const login = new Map([...darkTokens, ...getDeclarations(loginStyles, ".access")]);
for (const surface of ["field", "navigation-active", "marquee"]) {
  assertContrast(login, {
    foreground: "input",
    background: surface,
    minimum: nonTextContrastMinimum,
  });
  assertContrast(login, {
    foreground: "ring",
    background: surface,
    minimum: nonTextContrastMinimum,
  });
  assertContrast(login, {
    foreground: mutedForegroundRole,
    background: surface,
    minimum: normalTextContrastMinimum,
  });
}

// The teacher area overrides semantic roles on <html>; every shared pair still holds there.
const teacherTokens = await readFile(path.join(repositoryRoot, teacherAreaTokenPath), "utf8");
// Tokens the teacher area inherited before Pedra stay pinned to their previous values.
const teacherBaseline = await readFile(path.join(repositoryRoot, teacherBaselinePath), "utf8");
const teacherReference = getDeclarations(teacherTokens, ":root");
const teacherLight = new Map([
  ...lightTokens,
  ...teacherReference,
  ...getDeclarations(teacherBaseline, 'html[data-area="teacher"]:not(.dark)'),
  ...getDeclarations(teacherTokens, 'html[data-area="teacher"]:not(.dark)'),
]);
const teacherDark = new Map([
  ...darkTokens,
  ...teacherReference,
  ...getDeclarations(teacherBaseline, 'html[data-area="teacher"].dark'),
  ...getDeclarations(teacherTokens, 'html[data-area="teacher"].dark'),
]);
assert.match(globalStyles, /@import "\.\/tokens\/area-teacher\.css";/u);
assert.match(
  globalStyles,
  /@import "\.\/tokens\/effects\.css";\n@import "\.\/tokens\/area-teacher-baseline\.css";/u,
);
assert.equal(
  getDeclarations(teacherBaseline, 'html[data-area="teacher"]').get("--lz-font-display"),
  'Cambria, Georgia, "Times New Roman", serif',
);
for (const tokens of [teacherLight, teacherDark]) {
  for (const [foreground, background] of [
    ...textContrastPairs,
    ["mark-present", "card"],
    ["mark-absent", "card"],
    ["mark-present", "mark-present-surface"],
    ["mark-absent", "mark-absent-surface"],
    ["highlight-foreground", "highlight"],
    [mutedForegroundRole, "background"],
  ]) {
    assertContrast(tokens, { foreground, background, minimum: normalTextContrastMinimum });
  }
  for (const background of ["background", "card", "popover", "field", "accent", "muted"]) {
    for (const foreground of ["input", "ring"]) {
      assertContrast(tokens, { foreground, background, minimum: nonTextContrastMinimum });
    }
  }
}

// Pedra typography (decision 0028): next/font self-hosts both families and exposes them on <html>.
assert.match(typographyTokens, /--lz-font-body:\s+var\(--font-hanken-grotesk, "Hanken Grotesk"\)/u);
assert.match(typographyTokens, /--lz-font-display: var\(--font-newsreader, "Newsreader"\)/u);
assert.match(typographyTokens, /--lz-font-numeric: var\(--lz-font-body\);/u);
assert.doesNotMatch(typographyTokens, /no-webfont/u);
assert.doesNotMatch(globalStyles, /@fontsource/u);
for (const token of [
  "font-body",
  "font-display",
  "font-numeric",
  "text-display",
  "text-h1",
  "text-h2",
  "text-h3",
  "text-body",
  "text-control",
  "text-caption",
  "text-micro",
  "tracking-label",
]) {
  assert.match(typographyTokens, new RegExp(`--lz-${token}:`, "u"));
  assert.match(tailwindBridge, new RegExp(`--${token}: var\\(--lz-${token}\\);`, "u"));
}
const headingSizes = getDeclarations(typographyTokens, ":root");
const [h1Size, h2Size, h3Size] = ["h1", "h2", "h3"].map((level) =>
  Number.parseFloat(headingSizes.get(`--lz-text-${level}`)),
);
assert.ok(h1Size > h2Size && h2Size > h3Size, "Heading scale must grow from h3 to h1.");
for (const token of ["display", "h1", "h2", "h3", "body", "control", "caption", "micro"]) {
  assert.match(
    tailwindBridge,
    new RegExp(`--text-${token}--line-height: var\\(--lz-leading-${token}\\);`, "u"),
  );
}

assert.match(scaleTokens, /--lz-space-unit: 0\.25rem;/u);
assert.match(tailwindBridge, /--spacing: var\(--lz-space-unit\);/u);
for (const size of ["sm", "md", "lg"]) {
  assert.match(scaleTokens, new RegExp(`--lz-control-${size}:`, "u"));
  assert.match(
    tailwindBridge,
    new RegExp(`--spacing-control-${size}: var\\(--lz-control-${size}\\);`, "u"),
  );
}
for (const radius of ["sm", "md", "lg", "xl", "full"]) {
  assert.match(scaleTokens, new RegExp(`--lz-radius-${radius}:`, "u"));
  assert.match(
    tailwindBridge,
    new RegExp(`--radius-${radius}: var\\(--lz-radius-${radius}\\);`, "u"),
  );
}
const rootEffects = getDeclarations(effectsTokens, ":root");
const darkEffects = getDeclarations(effectsTokens, ".dark");
for (const shadow of ["sm", "md", "lg", "focus"]) {
  assert.ok(rootEffects.has(`--lz-shadow-${shadow}`), `Missing light ${shadow} shadow.`);
  assert.ok(darkEffects.has(`--lz-shadow-${shadow}`), `Missing dark ${shadow} shadow.`);
  assert.match(
    tailwindBridge,
    new RegExp(`--shadow-${shadow}: var\\(--lz-shadow-${shadow}\\);`, "u"),
  );
}
for (const effects of [rootEffects, darkEffects]) {
  assert.equal(
    effects.get("--lz-shadow-focus"),
    "0 0 0 2px var(--focus-gap), 0 0 0 4px var(--ring)",
  );
  assert.equal(
    effects.get("--lz-shadow-focus-invalid"),
    "0 0 0 2px var(--focus-gap), 0 0 0 4px var(--destructive)",
  );
}
// The focus gap follows the surface: each surface that changes it redeclares the shadow.
assert.equal(rootEffects.get("--focus-gap"), "var(--background)");
const focusSurfaceEffects = getDeclarations(
  effectsTokens,
  ":is(.bg-card, .bg-popover, .lz-command-menu)",
);
assert.equal(
  focusSurfaceEffects.get("--lz-shadow-focus"),
  "0 0 0 2px var(--focus-gap), 0 0 0 4px var(--ring)",
);
assert.match(tailwindBridge, /--ease-standard: var\(--lz-ease-standard\);/u);
for (const duration of ["fast", "base", "slow"]) {
  assert.match(effectsTokens, new RegExp(`--lz-duration-${duration}:`, "u"));
  // duration-* utilities come from @utility blocks (not @theme) so they
  // resolve the token at use time.
  assert.match(
    tailwindBridge,
    new RegExp(
      `@utility duration-${duration} \\{\\n  transition-duration: var\\(--lz-duration-${duration}\\);`,
      "u",
    ),
  );
}
assert.match(effectsTokens, /--lz-opacity-disabled: 0\.45;/u);
assert.match(tailwindBridge, /--opacity-disabled: var\(--lz-opacity-disabled\);/u);

assert.match(storybookMain, /"@storybook\/addon-a11y"/u);
assert.match(storybookPreview, /theme:/u);
assert.match(storybookPreview, /defaultValue: "light"/u);
assert.match(storybookPreview, /globals\.theme === "dark"/u);
assert.match(tokensStory, /title: "Foundations\/Tokens"/u);
for (const story of ["Colors", "Typography", "ScaleAndEffects"]) {
  assert.match(tokensStory, new RegExp(`export const ${story}:`, "u"));
}
assert.match(tokensStory, /Education/u);

await assertComponentContracts(repositoryRoot);
assert.match(classNameUtility, /extendTailwindMerge/u);
for (const token of ["display", "h1", "h2", "h3", "body", "control", "caption", "micro"]) {
  assert.match(classNameUtility, new RegExp(`"${token}"`, "u"));
}

for (const hostStyle of hostStyles) {
  await assertHostStyles(hostStyle);
}
await assertHostEntrypointsAreImported();
