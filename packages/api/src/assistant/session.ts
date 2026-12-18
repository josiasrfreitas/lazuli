import { SchemaReply } from "./record.js";
import { WorkingCopies, checkSize } from "./retention.js";
import type { History } from "./history.js";
import { randomUUID } from "node:crypto";
import { resolveStaffIdentity } from "@lazuli/auth";
import { CAPABILITIES } from "@lazuli/auth/capabilities";
import type { TransactionClient } from "@lazuli/db";
import { chatAccessFor, isChatViewAsProfile, type ChatViewAsProfile } from "../chat/access.js";
import type { Context, StaffUser } from "../trpc/context.js";
import { holdsCapability, isAdministrator } from "../trpc/rbac.js";
import type { ResultRequest, ResultWindow } from "./answer.js";
import type { Result, Results } from "./result.js";
import {
  Aliases,
  createAliasBook,
  type AliasBook,
  directory,
  type Protected,
  type Revealed,
} from "./aliases.js";
import { nameLists } from "./names/load.js";
import { sources } from "./sources/index.js";
import { permitted, querySource, type Request } from "./sources/registry.js";
import { SourceError, type Column, type Source } from "./sources/contract.js";
import { answerText, sourceLabels } from "./presentation.js";
import { grants, page } from "./window.js";

export type Session = Pick<Context, "staffUser" | "db" | "requestId" | "now"> & {
  viewAs?: ChatViewAsProfile;
};
export type VisibleSource = Pick<Source, "key" | "meaning" | "example" | "date"> & {
  columns: readonly (Pick<Column, "type" | "unit" | "filter" | "acceptedValues"> & {
    name: string;
  })[];
};
type Saved = { id: string; result: Result };
export type Conversation = {
  checkHistory?(history: History): void;
  catalog(): Promise<readonly VisibleSource[]>;
  read(request: Request): Promise<Saved>;
  keep(result: Result, from: readonly string[]): Promise<Saved>;
  /** On cancellation or failure discard this turn’s ids. An id is never reassigned. */
  discard(ids: readonly string[]): Promise<void>;
  result(id: string): Promise<Result>;
  /** Registered people and contacts only. A question goes to the model through `protect`. */
  mask(text: string, offered?: ReadonlySet<string>): Promise<string>;
  /** Everything the model may read of a question, and what was taken out of it. */
  protect(text: string, options?: ProtectOptions): Promise<Protected>;
  deliver(text: string): Promise<Revealed>;
  window(request: ResultRequest): Promise<ResultWindow>;
};
export type ProtectOptions = { offered?: ReadonlySet<string>; release?: readonly string[] };
type State = AliasBook & { next: number; scope: string; results: Results };
/** Private server JSON. Never accept snapshots from the browser or the model. */
export type ConversationSnapshot = {
  version: 1;
  conversationId: string;
  scope: string;
  salt: string;
  next: number;
  mentions?: string[];
  readIds?: string[];
  released?: string[];
  ids: [string, string][];
  results: [string, Result][];
};
const conversations = new WorkingCopies<State>();
const timeout = 2000;
function deny(): never {
  throw new SourceError("Sem acesso. Inicie uma nova conversa.", "read_no_access");
}
async function identify(tx: TransactionClient, session: Session): Promise<StaffUser> {
  const user = session.staffUser;
  if (!user) deny();
  const current = resolveStaffIdentity(
    await tx.user.findUnique({
      where: { id: user.id },
      include: {
        employeeProfile: { select: { userId: true } },
        teacherProfile: { select: { departureDate: true, deletedAt: true } },
      },
    }),
    { requestedRole: user.role, now: session.now ?? new Date() },
  );
  if (!current || current.role !== user.role || !isAdministrator(current)) deny();
  if (
    session.viewAs !== undefined &&
    (!isChatViewAsProfile(session.viewAs) || current.role !== "SYSTEM_ADMIN")
  )
    deny();
  return chatAccessFor(current, session.viewAs);
}
function scope(actor: StaffUser, session: Session): string {
  return JSON.stringify([
    actor.id,
    session.staffUser?.role,
    session.viewAs,
    actor.role,
    CAPABILITIES.filter((cap) => holdsCapability(actor, cap)),
  ]);
}
export async function createConversation(session: Session): Promise<string> {
  const actor = await session.db.$transaction((tx) => identify(tx, session), { timeout });
  const id = randomUUID();
  conversations.set(id, {
    next: 1,
    scope: scope(actor, session),
    ...createAliasBook(),
    results: new Map(),
  });
  return id;
}

async function revalidate(session: Session, id: string): Promise<State> {
  const state = conversations.get(id);
  if (!state) deny();
  const actor = await session.db.$transaction((tx) => identify(tx, session), { timeout });
  if (scope(actor, session) !== state.scope) deny();
  return state;
}
export async function exportConversation(
  session: Session,
  conversationId: string,
): Promise<ConversationSnapshot> {
  const {
    scope: access,
    ids,
    results,
    salt,
    next,
    mentions,
    reads,
    released,
  } = await revalidate(session, conversationId);
  return structuredClone({
    version: 1,
    conversationId,
    scope: access,
    salt,
    next,
    mentions: [...mentions],
    readIds: [...reads.keys()],
    released: [...released],
    ids: [...ids],
    results: [...results],
  });
}
/** Drop only the local copy after the engine has committed its own transaction. */
export async function forgetConversation(session: Session, conversationId: string): Promise<void> {
  const state = await revalidate(session, conversationId);
  if (conversations.get(conversationId) === state) conversations.delete(conversationId);
}
export async function importConversation(
  session: Session,
  snapshot: ConversationSnapshot,
): Promise<string> {
  const { conversationId, scope: access, ids, results, salt, next } = snapshot;
  const actor = await session.db.$transaction((tx) => identify(tx, session), { timeout });
  if (scope(actor, session) !== access || !validSnapshot(snapshot)) deny();
  const current = conversations.get(conversationId);
  if (current) {
    if (current.scope !== access || current.salt !== salt || current.next < next) deny();
    return conversationId;
  }

  checkSize(snapshot);
  conversations.set(conversationId, {
    scope: access,
    mentions: new Set(snapshot.mentions),
    released: new Set(snapshot.released),
    reads: new Map(
      results
        .filter(([id]) => snapshot.readIds?.includes(id))
        .map(([id, result]) => [id, grants(result)]),
    ),
    ids: new Map(ids),
    results: new Map(structuredClone(results)),
    salt,
    next,
  });
  return conversationId;
}

function saved(state: State, id: string): Result {
  const result = state.results.get(id);
  if (!result)
    throw new SourceError(
      "Resultado indisponível. Consulte a fonte novamente.",
      "read_result_unavailable",
    );
  return structuredClone(result);
}
function store(state: State, result: Result): Saved {
  const id = "r" + String(state.next++);
  state.results.set(id, result);
  try {
    checkSize(state);
    state.results.set(id, structuredClone(result));
  } catch (error) {
    state.results.delete(id);
    throw error;
  }
  return { id, result };
}
type Read = {
  actor: StaffUser;
  tx: TransactionClient;
  visible: Source[];
  aliases: () => Promise<Aliases>;
};
function reader(
  session: Session,
  options: { state: State; signal: AbortSignal; conversationId: string },
) {
  const { state, signal } = options;
  // Each read rebuilds the directory. Keep typed fragments only for this open turn.
  const literals = new Map<string, string>();
  return async <T>(run: (read: Read) => Promise<T>): Promise<T> => {
    signal.throwIfAborted();
    return session.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        const actor = await identify(tx, session);
        if (
          scope(actor, session) !== state.scope ||
          conversations.get(options.conversationId) !== state
        )
          deny();
        const visible = sources
          .filter((source) => holdsCapability(actor, ...source.capabilities))
          .map((source) => permitted(source, actor));
        const aliases = async (): Promise<Aliases> =>
          new Aliases({ ...state, literals }, await directory(tx, visible));
        const response = await run({ tx, actor, visible, aliases });
        signal.throwIfAborted();
        return response;
      },
      { timeout },
    );
  };
}
async function readVisibleSource(
  session: Session,
  { tx, actor, visible, aliases, request }: Read & { request: Request },
): Promise<Result> {
  const source = visible.find((item) => item.key === request.nome);
  if (!source) deny();
  const paths = new Set(visible.flatMap((item) => item.paths));
  const reply = await querySource(
    {
      tx,
      session: {
        db: session.db,
        requestId: session.requestId ?? randomUUID(),
        now: session.now ?? new Date(),
        references: await aliases(),
        authorize: () => Promise.resolve({ actor, paths }),
      },
    },
    { source: sources.find((item) => item.key === source.key) ?? source, request },
  );
  if (reply.status === "feedback" && request.esquema === true) throw new SchemaReply(reply.message);
  if (reply.status !== "ok") throw new SourceError(reply.message);
  return reply.result;
}

export async function openConversation(
  ...[session, conversationId, { signal }]: [Session, string, { signal: AbortSignal }]
): Promise<Conversation> {
  signal.throwIfAborted();
  const state = await revalidate(session, conversationId);
  const checked = reader(session, { state, signal, conversationId });
  return {
    checkHistory(history) {
      signal.throwIfAborted();
      checkSize({ ...state, history });
      conversations.renew(conversationId);
    },
    catalog: () =>
      checked(({ visible }) => Promise.resolve(visible.map((source) => describe(source)))),
    async read(request) {
      const result = await checked((read) => readVisibleSource(session, { ...read, request }));
      const stored = store(state, result);
      state.reads.set(stored.id, grants(result));
      return stored;
    },
    async keep(result, from) {
      await checked(() => {
        if (from.length === 0) deny();
        for (const id of from) saved(state, id);
        return Promise.resolve();
      });
      return store(state, result);
    },
    discard(ids) {
      for (const id of ids) {
        state.results.delete(id);
        state.reads.delete(id);
      }
      return Promise.resolve();
    },
    result: (id) => checked(() => Promise.resolve(saved(state, id))),
    mask: (text, offered) =>
      checked(async ({ aliases }) => {
        const directoryEntries = await aliases();
        return directoryEntries.mask(text, offered);
      }),
    async protect(text, options = {}) {
      const lists = await nameLists.read();
      return checked(async ({ aliases }) => {
        const directoryEntries = await aliases();
        return directoryEntries.protect(text, { ...options, lists });
      });
    },
    deliver: (text) =>
      checked(async ({ aliases, visible }) => {
        const directoryEntries = await aliases();
        const show = answerText(sourceLabels(visible.map((source) => describe(source))));
        return directoryEntries.deliver(show(text));
      }),
    window: (request) =>
      checked(async ({ aliases, visible }) => {
        if (request.conversation !== conversationId) deny();
        return page(request, {
          result: saved(state, request.result),
          aliases: await aliases(),
          labels: sourceLabels(visible.map((source) => describe(source))),
        });
      }),
  };
}

function describe({ key, meaning, example, date, columns }: Source): VisibleSource {
  return {
    key,
    meaning,
    example,
    date,
    columns: Object.entries(columns).map(([name, { type, unit, filter, acceptedValues }]) => ({
      name,
      type,
      unit,
      filter,
      ...(acceptedValues ? { acceptedValues } : {}),
    })),
  };
}

function validSnapshot({ version, results, salt, next }: ConversationSnapshot): boolean {
  return (
    version === 1 &&
    /^[a-f0-9]{64}$/u.test(salt) &&
    Number.isSafeInteger(next) &&
    next >= 1 &&
    results.every(([id]) => /^r[1-9]\d*$/u.test(id) && Number(id.slice(1)) < next)
  );
}
