import type { Prisma } from "@lazuli/db";
import type { ModelMessage } from "ai";
import type { Context, StaffUser } from "../trpc/context.js";
import { authorizedEvidence, type Evidence } from "./evidence.js";
const MAX_HISTORY_TURNS = 6;
const MESSAGES_PER_TURN = 2;
const HISTORY_BYTES = 40_000;
const HISTORY_TEXT_BYTES = 5000;
type Entry = {
  session?: { role: StaffUser["role"]; simulatedProfile: string | null };
  role: string;
  text: string;
  toolCalls?: { input: Prisma.JsonValue }[];
};
import { chatAccessFor, isChatViewAsProfile } from "./access.js";
function authorizedSession(entry: Entry, access?: StaffUser): boolean {
  if (!access || !access.isEnabled) return false;
  if (!entry.session)
    return access.role === "SYSTEM_ADMIN" || !!entry.toolCalls?.length || entry.role === "USER";
  const { role, simulatedProfile } = entry.session;
  const view =
    simulatedProfile && isChatViewAsProfile(simulatedProfile) ? simulatedProfile : undefined;
  return chatAccessFor({ ...access, role }, view).role === access.role;
}
function restore(row: Entry, access?: StaffUser): Evidence[] | null {
  const evidence: Evidence[] = [];
  const calls = row.toolCalls ?? [];
  for (const { input } of calls) {
    if (!input || typeof input !== "object" || !("evidence" in input)) continue;
    const item =
      access && typeof input.evidence === "string"
        ? authorizedEvidence(input.evidence, access)
        : null;
    if (!item) return null;
    evidence.push(item);
  }
  return evidence;
}
function serialize(row: Entry, evidence: Evidence[]): string {
  if (evidence.length > 0) return JSON.stringify({ evidence, text: row.text });
  return row.role === "ASSISTANT" && row.text.startsWith('{"evidence":')
    ? " " + row.text
    : row.text;
}
export function historyMessages(rows: Entry[], access?: StaffUser): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let remaining = HISTORY_BYTES;
  let plain = HISTORY_TEXT_BYTES;
  let index = 0;
  if (rows.some((row) => !authorizedSession(row, access) || !restore(row, access))) return [];
  for (const row of rows) {
    const evidence = restore(row, access)!;
    const content = serialize(
      row,
      evidence.map((item) => ({ ...item, id: "h" + String(++index) })),
    );
    remaining -= Buffer.byteLength(JSON.stringify(content));
    plain -= Buffer.byteLength(row.text);
    if ((remaining < 0 || plain < 0) && !(messages.length === 0 && evidence.length > 0)) break;
    if (content) messages.unshift({ role: row.role === "USER" ? "user" : "assistant", content });
  }
  return messages;
}
export async function readHistory(
  db: Pick<Context["db"], "chatMessage">,
  { sessionId, access }: { sessionId: string; access: StaffUser | undefined },
): Promise<ModelMessage[]> {
  const rows = await db.chatMessage.findMany({
    where: { sessionId, deletedAt: null },
    select: {
      session: { select: { role: true, simulatedProfile: true } },
      role: true,
      text: true,
      toolCalls: { select: { input: true }, orderBy: { position: "asc" } },
    },
    orderBy: { position: "desc" },
    take: MAX_HISTORY_TURNS * MESSAGES_PER_TURN,
  });
  return historyMessages(rows, access);
}
