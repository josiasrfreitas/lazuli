import { availableStaffRoles } from "@lazuli/auth/roles";
import type { Context, StaffUser } from "../trpc/context.js";
import type { ChatDataClass } from "./access.js";
import type { CostedChatRun } from "./limits.js";
import { maximumChatCostUsd, chatCostUsd, type ChatModelPrice } from "./models.js";
import { mayUseChat, readChatSettings, type ChatSettingsValues } from "./settings.js";

type Db = Context["db"];
/** A Prisma `Decimal` column as read, or null. */
type StoredDecimal = { toString: () => string } | null;

/** What the record keeps of one tool call: the request and how it ended, never its result. */
export type ChatToolCallRecord = {
  toolName: string;
  input: Record<string, string>;
  dataClass: ChatDataClass | null;
  outcome: "ok" | "denied" | "error";
};

export type ChatTurnStart = {
  staffUser: Pick<StaffUser, "id" | "role">;
  /** The id the browser kept with the conversation; absent for a new conversation. */
  sessionId: string | undefined;
  simulatedProfile: string | null;
  question: string;
  now: Date;
};

export type ChatRunRecord = {
  messageId: string;
  startedAt: Date;
  status: "running" | "finished" | "failed" | "disconnected";
  staffUserId: string;
  sessionId: string;
  modelId: string;
  /** The answer's text, without tool results. */
  text: string;
  toolCalls: ChatToolCallRecord[];
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  modelRequests: number;
  durationMs: number;
  finishReason: string;
  clientDisconnected: boolean;
  /** Prices in force for the model when it ran; null when the model had none. */
  prices: ChatModelPrice | null;
  serviceTier: string | null;
};

/** The chat's persistence, behind one seam so the responder can be tested without a database. */
export type ChatStore = {
  readSettings: () => Promise<ChatSettingsValues>;
  countPeople: (settings: ChatSettingsValues, now: Date) => Promise<number>;
  limitRuns: (since: Date) => Promise<CostedChatRun[]>;
  /**
   * Opens or continues the session and appends the question. Returns null when the session id
   * belongs to someone else. An unknown id, or one from another profile, starts a new session.
   */
  startTurn: (turn: ChatTurnStart) => Promise<{ sessionId: string } | null>;
  /** Appends the assistant message with its tool calls and the run's usage. */
  recordRun: (run: ChatRunRecord) => Promise<void>;
};

const MAX_TEXT_LENGTH = 20_000;
const OUTCOME = { ok: "OK", denied: "DENIED", error: "ERROR" } as const;

/** The prices a row stored, or null when it had none ("no estimate"). */
export function storedPrices(row: {
  inputUsdPerMillion: StoredDecimal;
  cachedInputUsdPerMillion: StoredDecimal;
  outputUsdPerMillion: StoredDecimal;
}): ChatModelPrice | null {
  if (row.inputUsdPerMillion === null || row.outputUsdPerMillion === null) return null;
  return {
    input: Number(row.inputUsdPerMillion.toString()),
    cachedInput: Number((row.cachedInputUsdPerMillion ?? row.inputUsdPerMillion).toString()),
    output: Number(row.outputUsdPerMillion.toString()),
  };
}

async function nextPosition(db: Pick<Db, "chatMessage">, sessionId: string): Promise<number> {
  const last = await db.chatMessage.aggregate({ where: { sessionId }, _max: { position: true } });
  return (last._max.position ?? -1) + 1;
}

async function continuedSession(db: Db, turn: ChatTurnStart): Promise<string | null | undefined> {
  if (turn.sessionId === undefined) return undefined;
  const session = await db.chatSession.findUnique({
    where: { id: turn.sessionId },
    select: { staffUserId: true, role: true, simulatedProfile: true, deletedAt: true },
  });
  if (session === null) return undefined;
  if (session.staffUserId !== turn.staffUser.id) return null;
  const sameProfile =
    session.role === turn.staffUser.role && session.simulatedProfile === turn.simulatedProfile;
  return session.deletedAt === null && sameProfile ? turn.sessionId : undefined;
}

export function prismaChatStore(db: Db): ChatStore {
  return {
    readSettings: () => readChatSettings(db),
    countPeople: async (settings, now) => {
      const users = await db.user.findMany({
        where: { deletedAt: null, isEnabled: true },
        select: {
          id: true,
          email: true,
          role: true,
          isEnabled: true,
          employeeProfile: { select: { userId: true } },
          teacherProfile: { select: { departureDate: true, deletedAt: true } },
        },
      });
      return users.filter((user) =>
        availableStaffRoles(user, now).some((role) => mayUseChat(settings, { id: user.id, role })),
      ).length;
    },
    limitRuns: async (since) => {
      const rows = await db.chatUsage.findMany({
        where: { deletedAt: null, createdAt: { gte: since } },
        select: {
          createdAt: true,
          staffUserId: true,
          inputTokens: true,
          outputTokens: true,
          cachedInputTokens: true,
          cacheWriteTokens: true,
          inputUsdPerMillion: true,
          cachedInputUsdPerMillion: true,
          outputUsdPerMillion: true,
        },
      });
      return rows.map((row) => {
        const prices = storedPrices(row);
        return {
          createdAt: row.createdAt,
          staffUserId: row.staffUserId,
          costUsd: prices === null ? maximumChatCostUsd(row) : chatCostUsd(row, prices),
        };
      });
    },
    startTurn: async (turn) => {
      const continued = await continuedSession(db, turn);
      if (continued === null) return null;
      return db.$transaction(async (tx) => {
        const created =
          continued === undefined
            ? await tx.chatSession.create({
                data: {
                  staffUserId: turn.staffUser.id,
                  role: turn.staffUser.role,
                  simulatedProfile: turn.simulatedProfile,
                  lastActiveAt: turn.now,
                },
                select: { id: true },
              })
            : null;
        const sessionId = continued ?? created?.id ?? "";
        await tx.chatSession.update({ where: { id: sessionId }, data: { lastActiveAt: turn.now } });
        await tx.chatMessage.create({
          data: {
            sessionId,
            position: await nextPosition(tx, sessionId),
            role: "USER",
            text: turn.question.slice(0, MAX_TEXT_LENGTH),
          },
        });
        return { sessionId };
      });
    },
    recordRun: (run) => recordRun(db, run),
  };
}

async function recordRun(db: Db, run: ChatRunRecord): Promise<void> {
  await db.$transaction(async (tx) => {
    const messageId = run.messageId;
    const counts = {
      status: run.status,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      cachedInputTokens: run.cachedInputTokens,
      cacheWriteTokens: run.cacheWriteTokens,
      reasoningTokens: run.reasoningTokens,
      modelRequests: run.modelRequests,
      durationMs: run.durationMs,
      finishReason: run.finishReason,
      clientDisconnected: run.clientDisconnected,
      serviceTier: run.serviceTier,
    };
    const existing = await tx.chatUsage.findUnique({
      where: { messageId },
      select: { status: true },
    });
    if (existing === null) {
      await tx.chatMessage.create({
        data: {
          id: messageId,
          sessionId: run.sessionId,
          position: await nextPosition(tx, run.sessionId),
          role: "ASSISTANT",
          text: "",
        },
      });
      await tx.chatUsage.create({
        data: {
          ...counts,
          createdAt: run.startedAt,
          staffUserId: run.staffUserId,
          sessionId: run.sessionId,
          messageId,
          modelId: run.modelId,
          inputUsdPerMillion: run.prices?.input ?? null,
          cachedInputUsdPerMillion: run.prices?.cachedInput ?? null,
          outputUsdPerMillion: run.prices?.output ?? null,
        },
      });
    } else {
      if (existing.status !== "running") return;
      await tx.chatUsage.update({ where: { messageId }, data: counts });
    }
    if (run.status === "running") return;
    await tx.chatMessage.update({
      where: { id: messageId },
      data: {
        text: run.text.slice(0, MAX_TEXT_LENGTH),
        toolCalls: {
          create: run.toolCalls.map((call, position) => ({
            position,
            toolName: call.toolName,
            input: call.input,
            dataClass: call.dataClass,
            outcome: OUTCOME[call.outcome],
          })),
        },
      },
    });
  });
}
