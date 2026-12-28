import { saoPauloMonthInstantBounds } from "@lazuli/domain";
import { saoPauloWeekBounds } from "../chat/limits.js";
import type { TransactionClient } from "@lazuli/db";
import { admissionLimit } from "../chat/budget.js";
import { chatModelPrice } from "../chat/models.js";
import { lockChatBudget, mayUseChat, readChatSettings } from "../chat/settings.js";
import { nextPosition, usageReader } from "../chat/store.js";
import { readLimits } from "../chat/usage-state.js";
import type { StaffUser } from "../trpc/context.js";
import { AssistantError } from "./failure.js";
import type { Reserve } from "./meter.js";
import { mayChooseModel, schoolLapisModel, type LapisModelId } from "./models.js";
import { cleanup, save } from "./persistence.js";
import type { Session } from "./session.js";

const leaseMs = 150_000,
  maxRequests = 11; // Includes the tool-free alias correction.
type Lease = {
  replay?: boolean;
  sessionId: string;
  messageId: string;
  started: Date;
  /** The model of this turn. Its reservation, its price and its record all come from here. */
  model: string;
};
type Reader = Pick<TransactionClient, "user" | "chatSettings">;
export async function enabled(db: Reader, user: StaffUser): Promise<boolean> {
  const row = await db.user.findFirst({
    where: { id: user.id, deletedAt: null, isEnabled: true },
    select: { chatVersion: true },
  });
  return row?.chatVersion === "LAPIS" && mayUseChat(await readChatSettings(db), user);
}
async function claim(
  tx: TransactionClient,
  {
    sessionId,
    staffUser,
    now,
    fresh,
  }: { sessionId: string; staffUser: StaffUser; now: Date; fresh: boolean },
): Promise<void> {
  const staffUserId = staffUser.id,
    role = staffUser.role;
  if (!(await enabled(tx, staffUser))) throw new Error("Disabled");
  const where = { staffUserId, session: { version: "LAPIS" as const }, status: "running" };
  await tx.chatUsage.updateMany({
    where: { ...where, createdAt: { lte: new Date(now.getTime() - leaseMs) } },
    data: { status: "failed", finishReason: "expired" },
  });
  if (await tx.chatUsage.count({ where })) throw new AssistantError("running");
  if (fresh) {
    await cleanup(tx, now);
    await tx.chatSession.create({
      data: { id: sessionId, staffUserId, role, version: "LAPIS", lastActiveAt: now },
    });
    return;
  }
  const existing = await tx.chatSession.findFirst({
    where: {
      id: sessionId,
      version: "LAPIS",
      staffUserId,
      role,
      deletedAt: null,
      assistantTurns: { some: { expiresAt: { gt: now } } },
    },
    select: { id: true },
  });
  if (!existing) throw new AssistantError("expired");
}
type Admission = { sessionId: string; fresh: boolean; turn?: string; model?: LapisModelId };
async function prior(
  tx: TransactionClient,
  { turn, sessionId, staffUser, now }: Admission & { staffUser: StaffUser; now: Date },
): Promise<Lease | null> {
  if (!turn) return null;
  const usage = await tx.chatUsage.findUnique({
    where: { messageId: turn },
    select: {
      sessionId: true,
      staffUserId: true,
      createdAt: true,
      status: true,
      modelId: true,
      session: { select: { version: true, role: true } },
    },
  });
  if (!usage) return null;
  if (
    usage.sessionId !== sessionId ||
    usage.staffUserId !== staffUser.id ||
    usage.session.version !== "LAPIS" ||
    usage.session.role !== staffUser.role
  )
    throw new AssistantError("expired");
  if (usage.status === "running" && now.getTime() - usage.createdAt.getTime() < leaseMs)
    throw new AssistantError("running");
  if (usage.status !== "finished") throw new AssistantError("gone");
  return {
    sessionId,
    messageId: turn,
    started: usage.createdAt,
    replay: true,
    model: usage.modelId,
  };
}
export async function begin(session: Session, admission: Admission): Promise<Lease> {
  const staffUser = session.staffUser;
  if (!staffUser) throw new Error("Unavailable");
  return session.db.$transaction(async (tx) => {
    await lockChatBudget(tx);
    const now = session.now ?? new Date();
    const existing = await prior(tx, { ...admission, staffUser, now });
    if (existing) return existing;
    const { sessionId, fresh, turn } = admission;
    const settings = await readChatSettings(tx);
    const model = admission.model ?? schoolLapisModel(settings.offeredModelIds);
    const price = chatModelPrice(model);
    if (!price) throw new Error("Unavailable");
    await claim(tx, { sessionId, staffUser, now, fresh });
    const position = await nextPosition(tx, sessionId);
    const { id: messageId } = await tx.chatMessage.create({
      data: { ...(turn ? { id: turn } : {}), sessionId, position, role: "ASSISTANT", text: "" },
      select: { id: true },
    });
    await tx.chatUsage.create({
      data: {
        messageId,
        sessionId,
        staffUserId: staffUser.id,
        modelId: model,
        createdAt: now,
        sharedTraffic: false,
        inputTokens: 0,
        cachedInputTokens: 0,
        reasoningTokens: 0,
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
    return { sessionId, messageId, started: now, model };
  });
}
export class PeriodClosed extends AssistantError {
  constructor() {
    super("budget");
    this.name = "PeriodClosed";
  }
}
export function checkPeriod(start: Date, { now, exempt }: { now: Date; exempt: boolean }): void {
  const month = saoPauloMonthInstantBounds(start);
  if (now < month.startInstant || now >= month.endExclusiveInstant) throw new PeriodClosed();
  if (exempt) return;
  const week = saoPauloWeekBounds(start);
  if (now < week.start || now >= week.end) throw new PeriodClosed();
}
/** The school's list says what the staff is offered; the developer is not bound by it. */
function offered(
  { offeredModelIds }: { offeredModelIds: readonly string[] },
  { staffUser, model }: { staffUser: StaffUser; model: string },
): boolean {
  return mayChooseModel(staffUser) || offeredModelIds.includes(model);
}
// An in-flight request remains charged at its ceiling even after a process crash.
// Reported usage replaces the hold in the same update as the token counters.
export function reserve(session: Session, lease: Lease): Reserve {
  const where = { messageId: lease.messageId, status: "running" };
  return async (amount) => {
    const reserved = await session.db.$transaction(async (tx) => {
      await lockChatBudget(tx);
      const now = session.now ?? new Date(),
        staffUser = session.staffUser;
      if (
        !staffUser ||
        !(await enabled(tx, staffUser)) ||
        now.getTime() - lease.started.getTime() >= leaseMs
      )
        throw new Error("Unavailable");
      checkPeriod(lease.started, { now, exempt: staffUser.role === "SYSTEM_ADMIN" });
      const settings = await readChatSettings(tx);
      const limits = await readLimits(
        { store: usageReader(tx), staffUser, now, modelId: lease.model },
        settings,
      );
      if (
        !offered(settings, { staffUser, model: lease.model }) ||
        !(amount > 0) ||
        !Number.isFinite(amount) ||
        admissionLimit(limits, amount)
      )
        throw new AssistantError("budget");
      return tx.chatUsage.update({
        select: { modelRequests: true },
        where: { ...where, uncertainUsd: null, modelRequests: { lt: maxRequests } },
        data: { uncertainUsd: amount, modelRequests: { increment: 1 } },
      });
    });
    return async (cost, usage) => {
      if (!Number.isFinite(cost) || cost < 0) throw new Error("Invalid usage");
      if (usage.outcome === "unknown") return;
      await session.db.chatUsage.updateMany({
        where: { ...where, modelRequests: reserved.modelRequests, uncertainUsd: { not: null } },
        data: {
          uncertainUsd: null,
          ...(usage.outcome === "unsent" ? { modelRequests: { decrement: 1 } } : {}),
          inputTokens: { increment: usage.inputTokens },
          outputTokens: { increment: usage.outputTokens },
          cachedInputTokens: { increment: usage.cachedInputTokens },
          reasoningTokens: { increment: usage.reasoningTokens },
        },
      });
    };
  };
}
export async function finish(
  session: Session,
  {
    lease,
    checkpoint,
    aborted,
  }: { lease: Lease; checkpoint?: { ordinal: number; value: string }; aborted: boolean },
): Promise<void> {
  await session.db.$transaction(async (tx) => {
    const now = session.now ?? new Date();
    const { messageId, sessionId, started } = lease;
    const durationMs = now.getTime() - started.getTime();
    const status = checkpoint ? "finished" : "failed";
    const reason = checkpoint ? "stop" : "error";
    await tx.chatUsage.update({
      where: { messageId, status: "running" },
      data: {
        durationMs,
        status: aborted ? "disconnected" : status,
        finishReason: aborted ? "aborted" : reason,
        clientDisconnected: aborted,
      },
    });
    if (checkpoint) {
      if (!session.staffUser || !(await enabled(tx, session.staffUser)) || durationMs >= leaseMs)
        throw new Error("Unavailable");
      await save(tx, { sessionId, now, ...checkpoint });
    }
  });
}
