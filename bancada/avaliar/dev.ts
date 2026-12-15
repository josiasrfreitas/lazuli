import { readFileSync } from "node:fs";
import type { Dialog } from "./light.js";
export const dev: Dialog[] = JSON.parse(
  readFileSync(new URL("./dev.json", import.meta.url), "utf8"),
);
