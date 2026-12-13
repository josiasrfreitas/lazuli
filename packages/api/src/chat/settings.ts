import { ADMINISTRATIVE_ROLES } from "@lazuli/auth/capabilities";
import { z } from "@lazuli/validators";

import type { Context, StaffUser } from "../trpc/context.js";

import { CHAT_MODEL_IDS, type ChatModelId } from "./models.js";

type Db = Pick<Context["db"], "chatSettings">;
type UserRole = StaffUser["role"];

const SINGLETON = "singleton";
const MAX_TOKENS = 1_000_000_000;
const MAX_ALLOWED_PEOPLE = 200;
const modelId = z.enum(CHAT_MODEL_IDS);
const offeredModels = z
  .array(modelId)
  .min(1)
  .max(CHAT_MODEL_IDS.length)
  .refine((ids) => new Set(ids).size === ids.length);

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
  offeredModelIds: ChatModelId[];
  defaultModelId: ChatModelId;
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

// Seed the first month only in the initial form. Saving or clearing it makes the owner's choice permanent.
const INITIAL_MONTH_OVERRIDE = { overrideMonth: "2026-12", overridePoolUsd: 75 };

export const DEFAULT_CHAT_SETTINGS: ChatSettingsValues = {
  monthlyPoolUsd: 100,
  ...INITIAL_MONTH_OVERRIDE,
  allowedRoles: ["SYSTEM_ADMIN", "ADMIN"],
  allowedUserIds: [],
  offeredModelIds: ["gpt-6-luna", "gpt-6.2-sol"],
  defaultModelId: "gpt-6-luna",
  complimentaryLargerDailyTokens: 250_000,
  complimentarySmallerDailyTokens: 2_500_000,
};

const STAFF_ROLES = ["TEACHER", ...ADMINISTRATIVE_ROLES] as const;

const tokens = z.number().int().min(0).max(MAX_TOKENS);

const MAX_POOL_USD = 9_999_999_999;
const CENT_USD = 0.01;
const dollars = z.number().min(0).max(MAX_POOL_USD).multipleOf(CENT_USD);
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
    offeredModelIds: offeredModels,
    defaultModelId: modelId,
    complimentaryLargerDailyTokens: tokens,
    complimentarySmallerDailyTokens: tokens,
  })
  .refine((values) => (values.overrideMonth === null) === (values.overridePoolUsd === null))
  .refine((values) => values.offeredModelIds.includes(values.defaultModelId), {
    message: "O modelo padrão precisa estar entre os modelos oferecidos.",
    path: ["defaultModelId"],
  });

export async function readChatSettings(db: Db): Promise<ChatSettingsView> {
  const row = await db.chatSettings.findUnique({
    where: { id: SINGLETON },
    select: {
      monthlyPoolUsd: true,
      overrideMonth: true,
      overridePoolUsd: true,
      allowedRoles: true,
      allowedUserIds: true,
      offeredModelIds: true,
      defaultModelId: true,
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
    allowedRoles: row.allowedRoles.filter((role) => STAFF_ROLES.includes(role)),
    allowedUserIds: row.allowedUserIds,
    offeredModelIds: offeredModels.parse(row.offeredModelIds),
    defaultModelId: modelId.parse(row.defaultModelId),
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
