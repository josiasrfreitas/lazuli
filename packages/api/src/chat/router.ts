import { haikuEnabled, isChatModelConfigured } from "@lazuli/integrations/chat-model";
import { z } from "@lazuli/validators";

import { activityTransaction } from "../activity/record.js";
import { lapisModelOptions, schoolLapisModel } from "../assistant/models.js";
import { staffProcedure, router, systemAdminProcedure } from "../trpc/init.js";
import { readDailyAllowance } from "./allowance.js";
import { chatUsageByPerson, chatUsageByPersonDay } from "./ledger.js";
import { HAIKU, CHAT_MODEL_IDS, offeredOptions } from "./models.js";
import { chatSessionsInputSchema, listChatSessions } from "./sessions.js";
import {
  chatPeople,
  mayUseChat,
  chatSettingsInputSchema,
  readChatSettings,
  ownVersionInputSchema,
  personVersionInputSchema,
  readOwnVersion,
  saveChatSettings,
  saveOwnVersion,
  savePersonVersion,
} from "./settings.js";
import { configuredModel } from "./provider.js";
import { prismaChatStore } from "./store.js";
import { pickerState, readPools, readOwnUsage } from "./usage-state.js";

const DEFAULT_USAGE_DAYS = 30;
const MAX_USAGE_DAYS = 90;

/** Staff can inspect availability and their personal usage independently of lab access. */
const chatUserProcedure = staffProcedure.use(async ({ ctx, next }) => {
  const settings = await readChatSettings(ctx.db);

  const offeredModelIds = settings.offeredModelIds.filter((id) =>
    configuredModel(id, settings.shareTraffic),
  );
  const defaultModelId =
    offeredModelIds.find((id) => id === settings.defaultModelId) ??
    offeredModelIds[0] ??
    settings.defaultModelId;
  return next({
    ctx: {
      savedDefault: settings.defaultModelId,
      settings: { ...settings, defaultModelId, offeredModelIds },
      configured: offeredModelIds.length > 0,
    },
  });
});

const pickerProcedure = chatUserProcedure.use(async ({ ctx, next }) => {
  const systemAdmin = ctx.staffUser.role === "SYSTEM_ADMIN";
  const { configured } = ctx;
  const pools = configured
    ? await readPools(
        { store: prismaChatStore(ctx.db), staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
        ctx.settings,
      )
    : null;
  const { defaultModelId, unavailable, limits } = pools
    ? pickerState(pools, ctx.settings)
    : { defaultModelId: ctx.settings.defaultModelId, unavailable: [], limits: null };
  const available = limits?.blockedBy === null;
  return next({
    ctx: {
      systemAdmin,
      limits,
      available,
      showModels: systemAdmin || available,
      picker: { ...ctx.settings, defaultModelId, unavailable },
    },
  });
});

export const chatRouter = router({
  /** Staff see the same response for a missing project and a depleted school pool. */
  status: pickerProcedure.query(({ ctx }) => {
    const { configured, available, systemAdmin, limits } = ctx;
    return {
      mayUse: mayUseChat(ctx.settings, ctx.staffUser),
      configured: systemAdmin ? configured : available,
      available,
      ...(systemAdmin
        ? {
            blockedBy: limits?.blockedBy ?? null,
            lapisModelId: schoolLapisModel(ctx.settings.offeredModelIds),
          }
        : {}),
      // Who may choose the model of Lápis, and only they, receives the choices.
      ...(systemAdmin ? { lapisModels: lapisModelOptions() } : {}),
      systemAdmin,
      defaultModelId: ctx.showModels ? ctx.picker.defaultModelId : ctx.savedDefault,
      unavailableModelIds: ctx.showModels ? ctx.picker.unavailable : [],
      modelIds: ctx.showModels ? ctx.settings.offeredModelIds : [],
    };
  }),
  usageByPersonDay: systemAdminProcedure
    .input(
      z
        .object({ days: z.number().int().min(1).max(MAX_USAGE_DAYS).default(DEFAULT_USAGE_DAYS) })
        .default({}),
    )
    .query(({ ctx, input }) =>
      chatUsageByPersonDay(ctx.db, { days: input.days, now: ctx.now ?? new Date() }),
    ),
  /** Only SYSTEM_ADMIN receives dollar prices. */
  models: pickerProcedure.query(({ ctx }) =>
    ctx.showModels ? offeredOptions(ctx.picker, ctx.systemAdmin) : [],
  ),
  /** Totals per person over every recorded question. */
  usageByPerson: systemAdminProcedure.query(({ ctx }) => chatUsageByPerson(ctx.db)),
  /** One person's sessions with their questions and tool calls, newest first. */
  sessions: systemAdminProcedure
    .input(chatSessionsInputSchema)
    .query(({ ctx, input }) => listChatSessions(ctx.db, input)),
  /** The school's tokens today against the provider's complimentary allowance. */
  dailyAllowance: systemAdminProcedure.query(async ({ ctx }) => {
    const settings = await readChatSettings(ctx.db);
    if (!settings.shareTraffic) return { enabled: false as const };
    return {
      enabled: true as const,
      ...(await readDailyAllowance(ctx.db, { settings, now: ctx.now ?? new Date() })),
    };
  }),
  /** The caller's own weekly meter and block state. */
  myUsage: chatUserProcedure.query(({ ctx }) =>
    readOwnUsage({
      settings: ctx.settings,
      configured: ctx.configured,
      store: prismaChatStore(ctx.db),
      staffUser: ctx.staffUser,
      now: ctx.now ?? new Date(),
    }),
  ),
  /** Who may use the chat and its limits (decision 0022: SYSTEM_ADMIN only). */
  readSettings: systemAdminProcedure.query(async ({ ctx }) => {
    const settings = await readChatSettings(ctx.db);
    const { openai, anthropic } = await readPools(
      {
        store: prismaChatStore(ctx.db),
        staffUser: ctx.staffUser,
        now: ctx.now ?? new Date(),
      },
      settings,
    );
    return {
      ...settings,
      sharingAvailable: isChatModelConfigured(undefined, true),
      amounts: openai.amounts,
      anthropicMonth: anthropic.amounts.month,
      anthropicWeek: anthropic.amounts.week,
      catalog: CHAT_MODEL_IDS.filter((id) => id !== HAIKU || haikuEnabled()),
    };
  }),
  /** Names to choose from in the setting; nobody but the SYSTEM_ADMIN reads this list. */
  people: systemAdminProcedure.query(({ ctx }) => chatPeople(ctx.db)),
  /** Which chat the caller's own Início opens. */
  ownVersion: systemAdminProcedure.query(({ ctx }) => readOwnVersion(ctx.db, ctx.staffUser.id)),
  /** Only the caller's own row: the account is the session's, and any other field is refused. */
  setOwnVersion: systemAdminProcedure.input(ownVersionInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "chat.setOwnVersion",
      work: (tx) => saveOwnVersion(tx, { userId: ctx.staffUser.id, version: input.version }),
      describe: () => ({ subject: { type: "school", name: "Versão do chat" } }),
    }),
  ),
  /** Which chat the Início of someone already allowed to use it opens. It grants nothing. */
  setPersonVersion: systemAdminProcedure
    .input(personVersionInputSchema)
    .mutation(async ({ ctx, input }) => {
      const { userId, version } = await activityTransaction(ctx, {
        action: "chat.setPersonVersion",
        work: (tx) => savePersonVersion(tx, input),
        describe: ({ changed, ...person }) =>
          changed
            ? {
                subject: { type: "employee", id: person.userId, name: person.name },
                description: person.version === "LAPIS" ? "Lápis ligado" : "Lápis desligado",
              }
            : null,
      });
      return { userId, version };
    }),
  saveSettings: systemAdminProcedure.input(chatSettingsInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "chat.saveSettings",
      work: (tx) => saveChatSettings({ db: tx, staffUserId: ctx.staffUser.id, values: input }),
      describe: () => ({ subject: { type: "school", name: "Configuração do chat" } }),
    }),
  ),
});
