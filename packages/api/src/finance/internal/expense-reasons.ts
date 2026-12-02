import { Prisma } from "@lazuli/db/prisma";
import type { CreateExpenseReasonInput } from "@lazuli/validators";
import { searchMatchSql } from "../../search.js";
import type { FinanceDatabase } from "./shared.js";

type Reason = { id: string; name: string };
type Creation =
  | { kind: "created" | "duplicate"; reason: Reason }
  | { kind: "similar"; reasons: Reason[] };
export type ExpenseReasonOperations = {
  expenseReasons(query: string): Promise<Reason[]>;
  createExpenseReason(input: CreateExpenseReasonInput): Promise<Creation>;
};

const MAX_RESULTS = 20;
const MIN_FUZZY_LENGTH = 4;
const REASON_SIMILARITY = 0.45;
const columns = { id: true, name: true } as const;

function reasonKey(name: string): string {
  return name
    .normalize("NFD")
    .replaceAll(/[\p{M}\s]/gu, "")
    .toLowerCase();
}

async function matches(
  db: FinanceDatabase,
  { query, includeTextSearch }: { query: string; includeTextSearch: boolean },
): Promise<Reason[]> {
  if (!query)
    return db.expenseReason.findMany({
      select: columns,
      orderBy: { name: "asc" },
      take: MAX_RESULTS,
    });
  const key = reasonKey(query);
  const score = Prisma.sql`similarity(normalized_name, ${key})`;
  // Compare the whole name for typos and contained names for qualified variants.
  const similar =
    key.length >= MIN_FUZZY_LENGTH
      ? Prisma.sql`(${score} >= ${REASON_SIMILARITY} OR
        (length(normalized_name) >= ${MIN_FUZZY_LENGTH} AND strpos(${key}, normalized_name) > 0) OR
        strpos(normalized_name, ${key}) > 0)`
      : Prisma.sql`false`;
  const predicate = includeTextSearch
    ? Prisma.sql`(${searchMatchSql(Prisma.sql`name`, query)} OR ${similar})`
    : similar;
  return db.$queryRaw<Reason[]>(Prisma.sql`
    SELECT id, name FROM "ExpenseReason" WHERE deleted_at IS NULL
      AND (normalized_name = ${key} OR ${predicate})
    ORDER BY (normalized_name = ${key}) DESC, ${score} DESC, name, id LIMIT ${MAX_RESULTS}
  `);
}

export function expenseReasonOperations(db: FinanceDatabase): ExpenseReasonOperations {
  return {
    expenseReasons: (query) => matches(db, { query, includeTextSearch: true }),
    async createExpenseReason({ name, confirmSimilar }) {
      const normalizedName = reasonKey(name);
      const where = { normalizedName, deletedAt: null };
      if (!confirmSimilar) {
        const reasons = await matches(db, { query: name, includeTextSearch: false });
        const existing = reasons.find((reason) => reasonKey(reason.name) === normalizedName);
        if (existing) return { kind: "duplicate", reason: existing };
        if (reasons.length > 0) return { kind: "similar", reasons };
      }
      const [created] = await db.expenseReason.createManyAndReturn({
        data: { name, normalizedName },
        select: columns,
        skipDuplicates: true,
      });
      if (created) return { kind: "created", reason: created };
      return {
        kind: "duplicate",
        reason: await db.expenseReason.findFirstOrThrow({ where, select: columns }),
      };
    },
  };
}
