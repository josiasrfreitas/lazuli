import { createServiceLogger } from "@lazuli/logging";

export const protectionLogger = createServiceLogger("web");

/** One aggregate per run. Never log provider text, URLs, arguments, IDs or row values. */
export class ProtectionCounts {
  attempted = 0;
  dropped = 0;
  invalidUsage = 0;
  missingUsage = 0;

  report(successful: number): void {
    protectionLogger.info(
      {
        refused_tool_calls: Math.max(0, this.attempted - successful),
        dropped_blocks: this.dropped,
        invalid_usage_steps: this.invalidUsage,
        missing_usage_steps: this.missingUsage,
      },
      "Chat protection",
    );
  }
}
