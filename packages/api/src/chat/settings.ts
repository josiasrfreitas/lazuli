import type { Prisma } from "@lazuli/db/prisma";
import { z } from "@lazuli/validators";

import type { Context, StaffUser } from "../trpc/context.js";
import type { ChatLimitSettings } from "./limits.js";
import { CHAT_MODEL_IDS, type ChatModelId } from "./models.js";

type Db = Pick<Context["db"], "chatSettings">;
type UserRole = StaffUser["role"];

const SINGLETON = "singleton";
const MAX_TOKENS = 1_000_000_000;
const MAX_ALLOWED_PEOPLE = 200;
const MAX_PLANS = 10;
const MAX_LABEL_LENGTH = 40;
const PLAN_KEY = /^[a-z][a-z0-9-]{0,31}$/u;

/**
 * A plan ("plano" in the interface): a named level of service pairing a model with the tokens
 * (input plus output) a person may use in one 5-hour window and in one São Paulo week. Everyone
 * who is not SYSTEM_ADMIN runs on the school's active plan. Plans are data, so a third one is
 * added in the setting, without a migration; nothing routes between them automatically.
 */
export type ChatPlan = ChatLimitSettings & { key: string; label: string; modelId: ChatModelId };

/**
 * PROVISIONAL: the limits below are placeholders until the cost of a real question is measured.
 * Tokens of the two models differ about twentyfold in price, so the per-plan figures will be
 * derived from the measured cost per question, not from these numbers.
 */
const LUNA_PLAN: ChatPlan = {
  key: "luna",
  label: "Luna",
  modelId: "gpt-6-luna",
  windowLimitTokens: 100_000,
  weeklyLimitTokens: 1_000_000,
};

export const DEFAULT_CHAT_PLANS: ChatPlan[] = [
  LUNA_PLAN,
  {
    key: "sol",
    label: "Sol",
    modelId: "gpt-6.2-sol",
    windowLimitTokens: 100_000,
    weeklyLimitTokens: 1_000_000,
  },
];

/**
 * Who may use the chat and how much: a global setting read and saved only by a SYSTEM_ADMIN, kept
 * as a singleton row like the finance settings (decision 0022). Without a row the defaults apply.
 * The role list is open to any role the schema adds later.
 */
export type ChatSettingsValues = {
  allowedRoles: UserRole[];
  allowedUserIds: string[];
  plans: ChatPlan[];
  activePlanKey: string;
  /**
   * The provider's complimentary tokens per UTC day for the whole school, per allowance group of
   * the model table. Informational, for the SYSTEM_ADMIN meter: never blocks anyone.
   */
  complimentaryLargerDailyTokens: number;
  complimentarySmallerDailyTokens: number;
};

export type ChatSettingsView = ChatSettingsValues & {
  updatedAt: Date | null;
  updatedByName: string | null;
};

export const DEFAULT_CHAT_SETTINGS: ChatSettingsValues = {
  allowedRoles: ["SYSTEM_ADMIN", "ADMIN"],
  allowedUserIds: [],
  plans: DEFAULT_CHAT_PLANS,
  activePlanKey: "luna",
  complimentaryLargerDailyTokens: 250_000,
  complimentarySmallerDailyTokens: 2_500_000,
};

const STAFF_ROLES = [
  "SYSTEM_ADMIN",
  "ADMIN",
  "SECRETARY",
  "TEACHER",
  "FINANCE",
] as const satisfies UserRole[];

const tokens = z.number().int().min(0).max(MAX_TOKENS);

const planSchema = z.object({
  key: z.string().regex(PLAN_KEY),
  label: z.string().trim().min(1).max(MAX_LABEL_LENGTH),
  modelId: z.enum(CHAT_MODEL_IDS),
  windowLimitTokens: tokens,
  weeklyLimitTokens: tokens,
});

const plansSchema = z
  .array(planSchema)
  .min(1)
  .max(MAX_PLANS)
  .refine((plans) => new Set(plans.map((plan) => plan.key)).size === plans.length, {
    message: "Cada plano precisa de uma chave própria.",
  });

export const chatSettingsInputSchema = z
  .object({
    allowedRoles: z.array(z.enum(STAFF_ROLES)).max(STAFF_ROLES.length),
    allowedUserIds: z.array(z.string().uuid()).max(MAX_ALLOWED_PEOPLE),
    plans: plansSchema,
    activePlanKey: z.string(),
    complimentaryLargerDailyTokens: tokens,
    complimentarySmallerDailyTokens: tokens,
  })
  .refine((values) => values.plans.some((plan) => plan.key === values.activePlanKey), {
    message: "O plano ativo precisa estar na lista.",
    path: ["activePlanKey"],
  });

/** The stored list, or the defaults when the column holds something this version cannot read. */
function storedPlans(value: Prisma.JsonValue): ChatPlan[] {
  const parsed = plansSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_CHAT_PLANS;
}

/** The school's active plan; the first plan when the key no longer names one. */
export function activeChatPlan(
  settings: Pick<ChatSettingsValues, "plans" | "activePlanKey">,
): ChatPlan {
  return (
    settings.plans.find((plan) => plan.key === settings.activePlanKey) ??
    settings.plans[0] ??
    LUNA_PLAN
  );
}

export async function readChatSettings(db: Db): Promise<ChatSettingsView> {
  const row = await db.chatSettings.findUnique({
    where: { id: SINGLETON },
    include: { updatedBy: { select: { name: true } } },
  });
  if (row === null) return { ...DEFAULT_CHAT_SETTINGS, updatedAt: null, updatedByName: null };
  return {
    allowedRoles: row.allowedRoles,
    allowedUserIds: row.allowedUserIds,
    plans: storedPlans(row.plans),
    activePlanKey: row.activePlanKey,
    complimentaryLargerDailyTokens: row.complimentaryLargerDailyTokens,
    complimentarySmallerDailyTokens: row.complimentarySmallerDailyTokens,
    updatedAt: row.updatedAt,
    updatedByName: row.updatedBy?.name ?? null,
  };
}

export async function saveChatSettings(input: {
  db: Db;
  staffUserId: string;
  values: ChatSettingsValues;
}): Promise<ChatSettingsView> {
  const values = {
    ...input.values,
    allowedRoles: [...new Set(input.values.allowedRoles)],
    allowedUserIds: [...new Set(input.values.allowedUserIds)],
  };
  await input.db.chatSettings.upsert({
    where: { id: SINGLETON },
    create: { id: SINGLETON, ...values, updatedById: input.staffUserId },
    update: { ...values, updatedById: input.staffUserId },
  });
  return readChatSettings(input.db);
}

/** Whether this staff member may use the chat: by active role or individually. */
export function mayUseChat(
  settings: Pick<ChatSettingsValues, "allowedRoles" | "allowedUserIds">,
  staffUser: Pick<StaffUser, "id" | "role">,
): boolean {
  return (
    settings.allowedRoles.includes(staffUser.role) || settings.allowedUserIds.includes(staffUser.id)
  );
}
