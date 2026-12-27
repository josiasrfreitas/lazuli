import { withSentryConfig } from "@sentry/nextjs/config";
import { networkInterfaces } from "node:os";
import { sentryBuildSettings } from "./telemetry-build/env.mjs";
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { URL } from "node:url";

const require = createRequire(import.meta.url);
const ocrDirectory = new URL("public/receipt-ocr/", import.meta.url);
mkdirSync(ocrDirectory, { recursive: true });
for (const asset of [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz",
]) {
  copyFileSync(require.resolve(asset), new URL(asset.split("/").at(-1), ocrDirectory));
}

const DEFAULT_IMAGE_QUALITY = 75;
const LOGIN_IMAGE_QUALITY = 90;
const REFERRER_POLICY = "Referrer-Policy";
const NO_REFERRER = "no-referrer";

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  // Keep the floating development badge from covering mobile account controls.
  devIndicators: false,
  logging: { incomingRequests: false },
  serverExternalPackages: ["@hatchet-dev/typescript-sdk"],
  allowedDevOrigins: [
    "*.lazuli.localhost",
    ...Object.values(networkInterfaces())
      .flat()
      .filter((entry) => entry?.family === "IPv4" && !entry.internal)
      .map((entry) => entry.address),
  ],
  async headers() {
    return [
      {
        source: "/login",
        headers: [{ key: REFERRER_POLICY, value: NO_REFERRER }],
      },
      {
        source: "/cadastrar-senha",
        headers: [{ key: REFERRER_POLICY, value: NO_REFERRER }],
      },
      {
        source: "/api/auth/reset-password/:token",
        headers: [{ key: REFERRER_POLICY, value: NO_REFERRER }],
      },
    ];
  },
  images: {
    qualities: [DEFAULT_IMAGE_QUALITY, LOGIN_IMAGE_QUALITY],
  },
  experimental: {
    // A single 50 MiB placement attachment is ~66.7 MiB as base64 in tRPC JSON.
    proxyClientMaxBodySize: "72mb",
    useTypeScriptCli: true,
    cpus: 2,
  },

  // Internal workspace packages are shipped as TypeScript source (T3 Turbo
  // "just-in-time" packages); Next transpiles them here.
  // Include transitive source packages too: Turbopack's TypeScript resolution
  // maps their NodeNext-style .js imports to the corresponding .ts/.tsx files.
  transpilePackages: [
    "@lazuli/api",
    "@lazuli/auth",
    "@lazuli/db",
    "@lazuli/domain",
    "@lazuli/job-contracts",
    "@lazuli/logging",
    "@lazuli/integrations",
    "@lazuli/storage",
    "@lazuli/ui",
    "@lazuli/validators",
  ],
  turbopack: {},

  typescript: {
    // The build script generates route types and runs tsc with tsconfig.json
    // before compilation. Avoid checking the resolver-only NodeNext config.
    ignoreBuildErrors: true,
    // Turbopack 16.2 resolves .js imports to TypeScript only in NodeNext mode.
    tsconfigPath: "tsconfig.turbopack.json",
  },
};

export default withSentryConfig(config, {
  org: "lazuli-ql",
  project: "lazuli-web",
  widenClientFileUpload: true,
  ...sentryBuildSettings,
});
