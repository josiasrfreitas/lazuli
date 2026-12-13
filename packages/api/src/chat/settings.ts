import type { Prisma } from "@lazuli/db/prisma";
import { z } from "@lazuli/validators";

import type { Context, StaffUser } from "../trpc/context.js";

import { CHAT_MODEL_IDS, type ChatModelId } from "./models.js";

type Db = Pick<Context["db"], "chatSettings">;
type UserRole = StaffUser["role"];

const SINGLETON = "singleton";
const MAX_TOKENS = 1_000_000_000;
const MAX_ALLOWED_PEOPLE = 200;
const MAX_PLANS = 10;
const MAX_LABEL_LENGTH = 40;
const PLAN_KEY = /^[a-z][a-z0-9-]{0,31}$/u;

export type ChatPlan = { key: string; label: string; modelId: ChatModelId };

const LUNA_PLAN: ChatPlan = {
  key: "luna",
  label: "Luna",
  modelId: "gpt-6-luna",
};

export const DEFAULT_CHAT_PLANS: ChatPlan[] = [
  LUNA_PLAN,
  {
    key: "sol",
    label: "Sol",
    modelId: "gpt-6.2-sol",
  },
];

/**
 * Who may use the chat and how much: a global setting read and saved only by a SYSTEM_ADMIN, kept
 * as a singleton row like the finance settings (decision 0022). Without a row the defaults apply.
 * The role list is open to any role the schema adds later.
 */
export type ChatSettingsValues = {
  monthlyPoolUsd: number;
  overrideMonth: string | null;
  overridePoolUsd: number | null;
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
  monthlyPoolUsd: 100,
  overrideMonth: "2026-12",
  overridePoolUsd: 75,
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

const dollars = z.number().min(0).max(9999999999).multipleOf(0.01);
const planSchema = z.object({
  key: z.string().regex(PLAN_KEY),
  label: z.string().trim().min(1).max(MAX_LABEL_LENGTH),
  modelId: z.enum(CHAT_MODEL_IDS),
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
    monthlyPoolUsd: dollars,
    overrideMonth: z
      .string()
      .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u)
      .nullable(),
    overridePoolUsd: dollars.nullable(),
    allowedRoles: z.array(z.enum(STAFF_ROLES)).max(STAFF_ROLES.length),
    allowedUserIds: z.array(z.string().uuid()).max(MAX_ALLOWED_PEOPLE),
    plans: plansSchema,
    activePlanKey: z.string(),
    complimentaryLargerDailyTokens: tokens,
    complimentarySmallerDailyTokens: tokens,
  })
  .refine((values) => (values.overrideMonth === null) === (values.overridePoolUsd === null))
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
    select: {
      monthlyPoolUsd: true,
      overrideMonth: true,
      overridePoolUsd: true,
      allowedRoles: true,
      allowedUserIds: true,
      plans: true,
      activePlanKey: true,
      complimentaryLargerDailyTokens: true,
      complimentarySmallerDailyTokens: true,
      updatedAt: true,
      updatedBy: { select: { name: true } },
    },
  });
  if (row === null) return { ...DEFAULT_CHAT_SETTINGS, updatedAt: null, updatedByName: null };
  return {
    monthlyPoolUsd: Number(row.monthlyPoolUsd),
    overrideMonth: row.overrideMonth,
    overridePoolUsd: row.overridePoolUsd === null ? null : Number(row.overridePoolUsd),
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
    staffUser.role === "SYSTEM_ADMIN" ||
    settings.allowedRoles.includes(staffUser.role) ||
    settings.allowedUserIds.includes(staffUser.id)
  );
}
