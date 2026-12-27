import type { TestContext } from "node:test";

/** The SDK reads the worktree emulator URL even when given an explicit test endpoint. */
export function isolateStorageEndpoint(context: TestContext): void {
  const emulator = process.env.STORAGE_EMULATOR_HOST;
  delete process.env.STORAGE_EMULATOR_HOST;
  context.after(() => {
    if (emulator) process.env.STORAGE_EMULATOR_HOST = emulator;
  });
}
