import { z } from "@lazuli/validators";

import type { Context, StaffUser } from "../trpc/context.js";
import type { ChatLimitSettings } from "./limits.js";

type Db = Pick<Context["db"], "chatSettings">;
type UserRole = StaffUser["role"];

const SINGLETON = "singleton";
const MAX_TOKENS = 1_000_000_000;
const MAX_ALLOWED_PEOPLE = 200;

/**
 * Who may use the chat and how much: a global setting read and saved only by a SYSTEM_ADMIN, kept
 * as a singleton row like the finance settings (decision 0022). Without a row the defaults apply.
 * The role list is open to any role the schema adds later.
 */
export type ChatSettingsValues = ChatLimitSettings & {
  allowedRoles: UserRole[];
  allowedUserIds: string[];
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
  windowLimitTokens: 100_000,
  weeklyLimitTokens: 1_000_000,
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

export const chatSettingsInputSchema = z.object({
  allowedRoles: z.array(z.enum(STAFF_ROLES)).max(STAFF_ROLES.length),
  allowedUserIds: z.array(z.string().uuid()).max(MAX_ALLOWED_PEOPLE),
  windowLimitTokens: z.number().int().min(0).max(MAX_TOKENS),
  weeklyLimitTokens: z.number().int().min(0).max(MAX_TOKENS),
  complimentaryLargerDailyTokens: z.number().int().min(0).max(MAX_TOKENS),
  complimentarySmallerDailyTokens: z.number().int().min(0).max(MAX_TOKENS),
});

export async function readChatSettings(db: Db): Promise<ChatSettingsView> {
  const row = await db.chatSettings.findUnique({
    where: { id: SINGLETON },
    include: { updatedBy: { select: { name: true } } },
  });
  if (row === null) return { ...DEFAULT_CHAT_SETTINGS, updatedAt: null, updatedByName: null };
  return {
    allowedRoles: row.allowedRoles,
    allowedUserIds: row.allowedUserIds,
    windowLimitTokens: row.windowLimitTokens,
    weeklyLimitTokens: row.weeklyLimitTokens,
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
