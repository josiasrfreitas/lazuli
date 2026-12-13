import { isChatModelConfigured } from "@lazuli/integrations/chat-model";
import { z } from "@lazuli/validators";

import { router, systemAdminProcedure } from "../trpc/init.js";
import { chatUsageByPerson, chatUsageByPersonDay } from "./ledger.js";
import { CHAT_MODEL_IDS, chatModelOptions, DEFAULT_CHAT_MODEL } from "./models.js";

const DEFAULT_USAGE_DAYS = 30;
const MAX_USAGE_DAYS = 90;

export const chatRouter = router({
  /** Whether the provider key is present, so the interface can say "not configured". */
  status: systemAdminProcedure.query(() => ({
    configured: isChatModelConfigured(),
    defaultModelId: DEFAULT_CHAT_MODEL,
    modelIds: [...CHAT_MODEL_IDS],
  })),
  usageByPersonDay: systemAdminProcedure
    .input(
      z
        .object({ days: z.number().int().min(1).max(MAX_USAGE_DAYS).default(DEFAULT_USAGE_DAYS) })
        .default({}),
    )
    .query(({ ctx, input }) =>
      chatUsageByPersonDay(ctx.db, { days: input.days, now: ctx.now ?? new Date() }),
    ),
  /** The accepted models with their list prices, for the model selector. */
  models: systemAdminProcedure.query(() => chatModelOptions()),
  /** Totals per person over every recorded question. */
  usageByPerson: systemAdminProcedure.query(({ ctx }) => chatUsageByPerson(ctx.db)),
});
