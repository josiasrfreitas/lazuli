import { z } from "@lazuli/validators";

import { adminProcedure, router } from "../trpc/init.js";
import { catalogClient, catalogSession } from "./client.js";
import type { JsonValue } from "./definition.js";
import { exportAccess } from "./export.js";

const MAX_KEY_LENGTH = 100;
const jsonInput = z.custom<JsonValue>(() => true);
const runInput = z
  .object({ key: z.string().min(1).max(MAX_KEY_LENGTH), input: jsonInput.optional() })
  .strict();

/**
 * The read catalog for the web application (client `app`): the fixed views of the home page are
 * catalog clients too. `run` and `exportAccess` answer a refusal with a typed `denied` instead of
 * FORBIDDEN, so every administrative profile is admitted and the catalog decides per item, call
 * and column (`capability-part` in the access table).
 */
export const catalogRouter = router({
  list: adminProcedure.query(({ ctx }) => catalogClient(catalogSession(ctx, "app")).list()),
  run: adminProcedure
    .input(runInput)
    .query(({ ctx, input }) =>
      catalogClient(catalogSession(ctx, "app")).run(input.key, input.input),
    ),
  exportAccess: adminProcedure
    .input(runInput)
    .query(({ ctx, input }) => exportAccess(catalogSession(ctx, "app"), input)),
});
