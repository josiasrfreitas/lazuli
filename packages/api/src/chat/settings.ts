import { ADMINISTRATIVE_ROLES } from "@lazuli/auth/capabilities";
import { isChatModelConfigured } from "@lazuli/integrations/chat-model";
import { TRPCError } from "@trpc/server";
import { z } from "@lazuli/validators";

import { visibleSubjects } from "../assistant/subjects.js";
import type { Context, StaffUser } from "../trpc/context.js";

import { CLAUDE_IDS, CHAT_MODEL_IDS, type ChatModelId } from "./models.js";

type Db = Pick<Context["db"], "chatSettings">;
type UserRole = StaffUser["role"];

const SINGLETON = "singleton";
const MAX_DAILY_TOKENS = 100_000_000;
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
 */
export type ChatSettingsValues = {
  shareTraffic: boolean;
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
  shareTraffic: false,
  monthlyPoolUsd: 100,
  ...INITIAL_MONTH_OVERRIDE,
  allowedRoles: ["SYSTEM_ADMIN", "ADMIN"],
  allowedUserIds: [],
  offeredModelIds: ["gpt-6-luna", "gpt-6.2-sol", ...CLAUDE_IDS],
  defaultModelId: "gpt-6-luna",
  complimentaryLargerDailyTokens: 250_000,
  complimentarySmallerDailyTokens: 2_500_000,
};

const STAFF_ROLES = [...ADMINISTRATIVE_ROLES] as [UserRole, ...UserRole[]];

const tokens = z.number().int().min(0).max(MAX_DAILY_TOKENS);

const MAX_POOL_USD = 1000;
const CENT_USD = 0.01;
const dollars = z.number().min(0).max(MAX_POOL_USD).multipleOf(CENT_USD);
export const chatSettingsInputSchema = z
  .object({
    shareTraffic: z.boolean().default(false),
    monthlyPoolUsd: dollars.min(CENT_USD),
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
    /** The version the form was opened with, null before the first save; a stale one is refused. */
    updatedAt: z.date().nullable(),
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
      shareTraffic: true,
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
    shareTraffic: row.shareTraffic,
    monthlyPoolUsd: Number(row.monthlyPoolUsd),
    overrideMonth: row.overrideMonth,
    overridePoolUsd: row.overridePoolUsd === null ? null : Number(row.overridePoolUsd),
    allowedRoles: row.allowedRoles.filter((role) =>
      STAFF_ROLES.some((allowed) => allowed === role),
    ),
    allowedUserIds: row.allowedUserIds,
    offeredModelIds: offeredModels.parse(row.offeredModelIds),
    defaultModelId: modelId.parse(row.defaultModelId),
    complimentaryLargerDailyTokens: row.complimentaryLargerDailyTokens,
    complimentarySmallerDailyTokens: row.complimentarySmallerDailyTokens,
    updatedAt: row.updatedAt,
    updatedByName: row.updatedBy?.name ?? null,
  };
}

/** People a SYSTEM_ADMIN may choose: enabled staff, the same rule `saveChatSettings` validates. */
export async function chatPeople(
  db: Pick<Context["db"], "user">,
): Promise<{ id: string; name: string; role: UserRole; version: OwnVersion["version"] }[]> {
  const people = await db.user.findMany({
    where: {
      role: { in: STAFF_ROLES.filter((role) => role !== "SYSTEM_ADMIN") },
      deletedAt: null,
      isEnabled: true,
    },
    select: { id: true, name: true, role: true, chatVersion: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return people.map(({ chatVersion, ...person }) => ({ ...person, version: chatVersion }));
}

/** Read under the save lock, so an old form never restores an access that was taken away. */
async function refuseStaleVersion(db: Db, openedVersion: Date | null): Promise<void> {
  const current = await db.chatSettings.findUnique({
    where: { id: SINGLETON },
    select: { updatedAt: true },
  });
  if (current?.updatedAt.getTime() !== openedVersion?.getTime())
    throw new TRPCError({
      code: "CONFLICT",
      message: "A configuração mudou depois que você abriu esta tela.",
    });
}

export async function saveChatSettings(input: {
  db: Db & Pick<Context["db"], "user" | "$executeRaw">;
  staffUserId: string;
  values: ChatSettingsValues & Pick<ChatSettingsView, "updatedAt">;
}): Promise<ChatSettingsView> {
  const { updatedAt: openedVersion, ...submitted } = input.values;
  const values = {
    ...submitted,
    allowedRoles: [...new Set(input.values.allowedRoles)],
    allowedUserIds: [...new Set(input.values.allowedUserIds)],
  };
  if (values.shareTraffic && !isChatModelConfigured(undefined, true))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Configure a chave do projeto com compartilhamento para ativar",
    });
  await lockChatBudget(input.db);
  await refuseStaleVersion(input.db, openedVersion);
  if (
    values.allowedUserIds.length > 0 &&
    (await input.db.user.count({
      where: {
        id: { in: values.allowedUserIds },
        role: { in: [...STAFF_ROLES] },
        deletedAt: null,
        isEnabled: true,
      },
    })) !== values.allowedUserIds.length
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Selecione apenas pessoas da administração.",
    });
  await input.db.chatSettings.upsert({
    where: { id: SINGLETON },
    create: { id: SINGLETON, ...values, updatedById: input.staffUserId },
    update: { ...values, updatedById: input.staffUserId },
  });
  return readChatSettings(input.db);
}

type ChatPerson = Pick<StaffUser, "id" | "role" | "isEnabled">;

/** Saved role grants are dormant. The active experience and domain User id decide access. */
export function hasChatGrant(
  settings: Pick<ChatSettingsValues, "allowedUserIds">,
  staffUser: Pick<ChatPerson, "id" | "role">,
): boolean {
  return (
    staffUser.role !== "TEACHER" &&
    (staffUser.role === "SYSTEM_ADMIN" || settings.allowedUserIds.includes(staffUser.id))
  );
}

export function mayUseChat(
  settings: Pick<ChatSettingsValues, "allowedUserIds">,
  staffUser: ChatPerson,
): boolean {
  return staffUser.isEnabled && hasChatGrant(settings, staffUser);
}

export async function mayUseChatOnHome(person: ChatPerson): Promise<boolean> {
  const { db } = await import("@lazuli/db");
  const settings = await db.chatSettings.findUnique({
    where: { id: SINGLETON },
    select: { allowedUserIds: true },
  });
  return mayUseChat(settings ?? DEFAULT_CHAT_SETTINGS, person);
}

export async function lockChatBudget(db: Pick<Context["db"], "$executeRaw">): Promise<void> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('chat:budget',0))`;
}

export async function chatOnHome(person: ChatPerson): Promise<{
  mayUseChat: boolean;
  lapis: boolean;
  /** What Lápis can answer for this person; empty for the other chat. */
  subjects: string[];
}> {
  if (!(await mayUseChatOnHome(person))) return { mayUseChat: false, lapis: false, subjects: [] };
  const { db } = await import("@lazuli/db");
  const user = await db.user.findUnique({
    where: { id: person.id },
    select: { chatVersion: true },
  });
  const lapis = user?.chatVersion === "LAPIS";
  return { mayUseChat: true, lapis, subjects: lapis ? visibleSubjects(person) : [] };
}

export const ownVersionInputSchema = z.object({ version: z.enum(["CURRENT", "LAPIS"]) }).strict();
type OwnVersion = z.infer<typeof ownVersionInputSchema>;

export function readOwnVersion(
  db: Pick<Context["db"], "user">,
  userId: string,
): Promise<OwnVersion> {
  return db.user
    .findUniqueOrThrow({ where: { id: userId }, select: { chatVersion: true } })
    .then(({ chatVersion }) => ({ version: chatVersion }));
}

/** Choosing a version never grants the chat: who may use it is decided apart. */
export async function saveOwnVersion(
  db: Pick<Context["db"], "user">,
  { userId, version }: OwnVersion & { userId: string },
): Promise<OwnVersion> {
  await db.user.update({ where: { id: userId }, data: { chatVersion: version } });
  return { version };
}

export const personVersionInputSchema = ownVersionInputSchema
  .extend({ userId: z.string().uuid() })
  .strict();

/** Read under the settings lock, so a person whose access is being taken away is refused. */
export async function savePersonVersion(
  db: Db & Pick<Context["db"], "user" | "$executeRaw">,
  { userId, version }: z.infer<typeof personVersionInputSchema>,
): Promise<OwnVersion & { userId: string; name: string; changed: boolean }> {
  await lockChatBudget(db);
  const person = await db.user.findFirst({
    where: { id: userId, role: { in: STAFF_ROLES }, deletedAt: null, isEnabled: true },
    select: { id: true, name: true, role: true, isEnabled: true, chatVersion: true },
  });
  if (!person || !mayUseChat(await readChatSettings(db), person))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Selecione uma pessoa da administração que já pode usar o chat.",
    });
  await saveOwnVersion(db, { userId, version });
  return { userId, version, name: person.name, changed: person.chatVersion !== version };
}
