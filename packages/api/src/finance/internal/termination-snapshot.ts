import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { CONTRACT_TERMINATION_KINDS, z, type ContractEndingKind } from "@lazuli/validators";

const idList = z.array(z.string()).default([]);
const EXIT_REASONS = ["COMPLETED", "TRANSFERRED", "DROPPED", "SUSPENDED", "CORRECTION"] as const;
const previousExitSchema = z.object({
  enrollmentId: z.string(),
  exitDate: z.string().nullable(),
  exitReason: z.enum(EXIT_REASONS).nullable(),
  progress: z.array(
    z.object({
      id: z.string(),
      endDate: z.string().nullable(),
      endReason: z.enum(["ADVANCED", ...EXIT_REASONS]).nullable(),
    }),
  ),
});
/** Older terminations recorded fewer facts, so whatever came later is optional. */
const snapshotSchema = z.object({
  /** Ended on the student's finance page, whose history is the one that can undo it. */
  onLedger: z.boolean().default(false),
  lines: z.array(z.object({ id: z.string(), principalCents: z.number() })).default([]),
  enrollmentIds: idList,
  settlementOrderId: z.string().nullable().default(null),
  totalCents: z.number().default(0),
  kind: z.enum(CONTRACT_TERMINATION_KINDS).default("WITHDRAWAL"),
  effectiveDate: z.string().optional(),
  recordedAt: z.string().optional(),
  student: z.object({ status: z.string() }).optional(),
  studentStatus: z.string().nullable().default(null),
  known: z.object({ contracts: z.array(z.string()), enrollments: z.array(z.string()) }).optional(),
  /** How each enrollment was before it ended, a later exit already recorded included. */
  previousExits: z.array(previousExitSchema).default([]),
  /** Tuition whose payment was reversed later, by installment. */
  reversedTuition: z
    .record(
      z.string(),
      z.object({
        /** All that is still due for it, paid or not. */
        dueCents: z.number(),
        /** The discount that brings the original amount down to it. */
        adjustmentId: z.string().nullable(),
      }),
    )
    .default({}),
});

export type TerminationSnapshot = Omit<
  z.infer<typeof snapshotSchema>,
  "effectiveDate" | "recordedAt"
> & {
  effectiveDate: string;
  /** The instant stamped on everything the termination waived, cancelled or removed. */
  recordedAt: Date;
};

export function readTerminationSnapshot(contract: {
  terminatedAt: Date;
  terminationSnapshot: Prisma.JsonValue;
}): TerminationSnapshot {
  const snapshot = snapshotSchema.parse(contract.terminationSnapshot);
  return {
    ...snapshot,
    effectiveDate: snapshot.effectiveDate ?? saoPauloDateOnly(contract.terminatedAt),
    recordedAt: snapshot.recordedAt ? new Date(snapshot.recordedAt) : contract.terminatedAt,
  };
}

/** Terminations recorded before pauses existed carry no kind. */
export function terminationKind(snapshot: Prisma.JsonValue): ContractEndingKind {
  if (snapshotValue(snapshot, "reason") === "COMPLETED") return "COMPLETION";
  return snapshotValue(snapshot, "kind") === "PAUSE" ? "PAUSE" : "WITHDRAWAL";
}

export function hasSettlement(snapshot: Prisma.JsonValue): boolean {
  return snapshotValue(snapshot, "settlementOrderId") !== null;
}

function snapshotValue(snapshot: Prisma.JsonValue, key: string): Prisma.JsonValue {
  return typeof snapshot === "object" && snapshot !== null && !Array.isArray(snapshot)
    ? (snapshot[key] ?? null)
    : null;
}

/** The student's finance page ended it, and its own history undoes it. */
export const endedOnLedger = (snapshot: Prisma.JsonValue): boolean =>
  snapshotValue(snapshot, "onLedger") === true;

/** When it was written, which can be after the day it says. */
export function recordedAtOf(snapshot: Prisma.JsonValue): string | null {
  const at = snapshotValue(snapshot, "recordedAt");
  return typeof at === "string" ? at : null;
}
