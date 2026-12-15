import type { OnAggregate } from "../agent-data/index.js";
import { runDataset } from "../run-dataset.js";
import type { TransactionClient } from "@lazuli/db";
import { availableStaffRoles } from "@lazuli/auth/roles";
import type { Context, StaffUser } from "../trpc/context.js";
import type { JsonValue } from "../catalog/definition.js";
import { withChatToolRead, type ChatToolRead } from "./tool-read.js";
import { messageText, readHistory } from "./history.js";
import { readLimits } from "./usage-state.js";
import {
  admissionLimit,
  remainingReservation,
  RESERVATION_TTL_MS,
  stepEstimate,
} from "./budget.js";
import type { CostedChatRun, ChatLimitState } from "./limits.js";
import {
  checkedCost,
  checkCounters,
  chatModelPrice,
  type ChatModelId,
  maximumChatCostUsd,
  chatCostUsd,
  type ChatModelPrice,
} from "./models.js";
import {
  lockChatBudget,
  hasChatGrant,
  readChatSettings,
  type ChatSettingsValues,
} from "./settings.js";

type Db = Context["db"];
/** A Prisma `Decimal` column as read, or null. */
type StoredDecimal = { toString: () => string } | null;

/** What the record keeps of one tool call: request structure and outcome only. */
export type ChatToolCallRecord = {
  toolName: string;
  input: Record<string, JsonValue>;
  dataClass: string | null;
  outcome: "ok" | "denied" | "error";
};

export type ChatTurnStart = {
  access?: StaffUser;
  staffUser: Pick<StaffUser, "id" | "role">;
  /** The id the browser kept with the conversation; absent for a new conversation. */
  sessionId: string | undefined;
  simulatedProfile: string | null;
  modelId: ChatModelId;
  masked?: boolean;
  shareTraffic: boolean;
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
  privacy?: import("./history.js").PrivateTurn;
  memory?: import("./evidence.js").Evidence[];
  droppedSentences?: number;
  unknownSteps: number;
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
  dataset?: (
    session: { staffUser: StaffUser; now: Date; onAggregate?: OnAggregate | undefined },
    input: JsonValue,
  ) => ReturnType<typeof runDataset>;
  readTool: ChatToolRead;
  readSettings: () => Promise<ChatSettingsValues>;
  countPeople: (settings: ChatSettingsValues, now: Date) => Promise<number>;
  limitRuns: (since: Date, now: Date) => Promise<CostedChatRun[]>;
  /**
   * Opens or continues the session and appends the question. Returns null when the session id
   * belongs to someone else. An unknown id, or one from another profile, starts a new session.
   */
  startTurn: (
    turn: ChatTurnStart,
  ) => Promise<
    | ({ sessionId: string; messageId: string } & Awaited<ReturnType<typeof readHistory>>)
    | { blocked: ChatLimitState & { blockedBy: "week" | "month" } }
    | null
  >;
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

async function continuedSession(
  db: Pick<Db, "chatSession">,
  turn: ChatTurnStart,
): Promise<string | null | undefined> {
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

function usageReader(
  db: Pick<Db, "user" | "chatUsage" | "chatSettings">,
): Pick<ChatStore, "readSettings" | "countPeople" | "limitRuns"> {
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
        availableStaffRoles(user, now).some((role) =>
          hasChatGrant(settings, { id: user.id, role }),
        ),
      ).length;
    },
    limitRuns: async (since, now) => {
      const cutoff = now.getTime() - RESERVATION_TTL_MS;
      const rows = await db.chatUsage.findMany({
        where: { deletedAt: null, createdAt: { gte: since } },
        select: {
          uncertainUsd: true,
          reservedUsd: true,
          modelId: true,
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
          modelId: row.modelId,
          staffUserId: row.staffUserId,
          costUsd:
            checkedCost(Number(row.uncertainUsd)) +
            (row.createdAt.getTime() > cutoff ? checkedCost(Number(row.reservedUsd)) : 0) +
            (prices === null ? maximumChatCostUsd(row) : chatCostUsd(row, prices)),
        };
      });
    },
  };
}
export function prismaChatStore(db: Db): ChatStore {
  return {
    ...usageReader(db),
    dataset: ({ staffUser, now, onAggregate }, input) =>
      runDataset({ db, staffUser, now, onAggregate, client: "chat" }, input),
    readTool: (read) => withChatToolRead(db, read),
    startTurn: (turn) =>
      db.$transaction(async (tx) => {
        await lockChatBudget(tx);
        const continued = await continuedSession(tx, turn);
        if (continued === null) return null;
        const { price, reservedUsd, blocked } = await planAdmission(tx, turn);
        if (blocked) return { blocked };

        let sessionId = continued;
        if (!sessionId) {
          const session = await tx.chatSession.create({
            data: {
              staffUserId: turn.staffUser.id,
              role: turn.staffUser.role,
              simulatedProfile: turn.simulatedProfile,
              lastActiveAt: turn.now,
            },
            select: { id: true },
          });
          sessionId = session.id;
        }
        await tx.chatSession.update({ where: { id: sessionId }, data: { lastActiveAt: turn.now } });
        const history = await readHistory(tx, {
          sessionId,
          access: turn.access,
          masked: turn.masked,
        });
        const position = await nextPosition(tx, sessionId);
        await tx.chatMessage.create({
          data: {
            sessionId,
            position,
            role: "USER",
            text: turn.question.slice(0, MAX_TEXT_LENGTH),
          },
        });
        const { id: messageId } = await tx.chatMessage.create({
          data: { sessionId, position: position + 1, role: "ASSISTANT", text: "" },
          select: { id: true },
        });
        await tx.chatUsage.create({
          data: {
            sessionId,
            messageId,
            staffUserId: turn.staffUser.id,
            createdAt: turn.now,
            modelId: turn.modelId,
            sharedTraffic: turn.shareTraffic,
            reservedUsd: checkedCost(reservedUsd),
            inputTokens: 0,
            outputTokens: 0,
            modelRequests: 0,
            durationMs: 0,
            status: "running",
            finishReason: "running",
            inputUsdPerMillion: price.input,
            cachedInputUsdPerMillion: price.cachedInput,
            outputUsdPerMillion: price.output,
          },
        });
        return { sessionId, messageId, ...history };
      }),
    recordRun: (run) => recordRun(db, run),
  };
}

function validateAccounting(run: ChatRunRecord): void {
  checkCounters([
    run.modelRequests,
    run.unknownSteps,
    run.inputTokens,
    run.outputTokens,
    run.cachedInputTokens,
    run.cacheWriteTokens,
    run.reasoningTokens,
  ]);
  if ((run.reasoningTokens ?? 0) > run.outputTokens || run.unknownSteps > run.modelRequests)
    throw new RangeError("Invalid chat totals");
  if (run.prices) chatCostUsd(run, run.prices);
}

async function recordRun(db: Db, run: ChatRunRecord): Promise<void> {
  await db.$transaction(async (tx) => {
    validateAccounting(run);
    const messageId = run.messageId;
    const counts = {
      uncertainUsd:
        run.unknownSteps > 0 && run.prices ? stepEstimate(run.prices) * run.unknownSteps : null,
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
    const reservedUsd =
      run.status === "running" && run.prices
        ? remainingReservation(run.prices, run.modelRequests)
        : 0;
    const result = await tx.chatUsage.updateMany({
      where: { messageId, status: "running" },
      data: { ...counts, reservedUsd: checkedCost(reservedUsd) },
    });
    if (!result.count || run.status === "running") return;
    await tx.chatMessage.update({
      where: { id: messageId },
      data: {
        text: messageText(run),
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

function admissionPrice(settings: ChatSettingsValues, turn: ChatTurnStart): ChatModelPrice {
  const price = chatModelPrice(turn.modelId);
  if (
    !price ||
    !settings.offeredModelIds.includes(turn.modelId) ||
    settings.shareTraffic !== turn.shareTraffic ||
    !hasChatGrant(settings, turn.staffUser)
  )
    throw new Error("Chat settings changed");
  return price;
}

async function planAdmission(
  tx: TransactionClient,
  turn: ChatTurnStart,
): Promise<{
  price: ChatModelPrice;
  reservedUsd: number;
  blocked: ReturnType<typeof admissionLimit>;
}> {
  const settings = await readChatSettings(tx);
  const price = admissionPrice(settings, turn);
  // Readers ignore expired holds immediately. A subsequent admission closes stale rows
  // under the budget lock without changing usage already reported by completed steps.
  await tx.chatUsage.updateMany({
    where: {
      status: "running",
      createdAt: { lte: new Date(turn.now.getTime() - RESERVATION_TTL_MS) },
    },
    data: { status: "failed", finishReason: "expired", reservedUsd: 0 },
  });
  const reservedUsd = remainingReservation(price, 0);
  const state = await readLimits({ ...turn, store: usageReader(tx) }, settings);
  const blocked = admissionLimit(state, reservedUsd);
  return { price, reservedUsd, blocked };
}
