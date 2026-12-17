import type { ResultRequest } from "@lazuli/api";
import { assistantReadSchema } from "@lazuli/validators";

const asked = assistantReadSchema.pick({ columns: true, offset: true, limit: true, sort: true });

/** Refuses the window the server would refuse, so a screen that works here works there too. */
export function assertAccepted(request: ResultRequest): void {
  asked.parse(request);
}
