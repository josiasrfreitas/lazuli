import { randomUUID } from "node:crypto";
import { withRisk } from "@lazuli/db/placement-risk";
import {
  exitRiskReasonLabels,
  type LedgerEnrollment,
  type SaveStudentLedgerInput,
} from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { placementRevisionData } from "../../semester-organization/data.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { toDateOnly } from "./shared.js";

type Why = NonNullable<SaveStudentLedgerInput["risks"]>[number];
type Mark = { id: string; active: boolean; why: Why | undefined };

const whyText = ({ reason, narrative }: Why): string =>
  [reason && exitRiskReasonLabels[reason], narrative].filter(Boolean).join(": ");

/** The reason stays in the history of the page, even for who is in no class formation. */
export const riskSentence = ({ text, risks = [] }: SaveStudentLedgerInput): string =>
  [text, ...risks.map((why) => whyText(why))].join(" · ");

/** Marks or closes the risk of enrollments that already existed, here and in the formation. */
export async function writeRisks(
  context: LedgerContext,
  { before, wanted }: { before: LedgerEnrollment[]; wanted: LedgerEnrollment[] },
): Promise<void> {
  for (const { id, risk } of wanted) {
    const known = before.find((row) => row.id === id);
    if (!known || known.risk === risk) continue;
    const why = context.risks?.find(({ enrollmentId }) => enrollmentId === id);
    if (risk && context.risks && !why) throw badRequest("Informe o motivo do risco de saída.");
    await writeRisk(context, { id, active: risk, why });
  }
}

async function writeRisk(context: LedgerContext, mark: Mark): Promise<void> {
  const { database, studentId } = context;
  const { id, active } = mark;
  // Whoever shows it is known while the risk is open: before it closes, or after it is marked.
  const closing = active ? [] : await showing(context, id);
  const { count } = await database.registration.updateMany({
    where: { id, studentId },
    data: { risk: active },
  });
  if (count === 0)
    throw badRequest(
      "Esta matrícula tem uma pendência de vínculo. Resolva a pendência antes de marcar o risco.",
    );
  for (const placementId of active ? await showing(context, id) : closing)
    await tellFormation(context, { placementId, mark });
}

async function showing(
  { database, studentId, today }: LedgerContext,
  id: string,
): Promise<string[]> {
  const rows = await database.semesterPlacement.findMany({
    where: {
      studentId,
      deletedAt: null,
      declinedAt: null,
      semester: { deletedAt: null, endDate: { gte: toDateOnly(today) } },
    },
    select: { id: true, exitRiskActive: true },
    orderBy: { id: "asc" },
  });
  const seen = await withRisk(database, rows);
  return seen.filter(({ risks }) => risks.some((risk) => risk.id === id)).map((row) => row.id);
}

/** The same record a risk marked in the formation leaves, so both tell one story. */
async function tellFormation(
  { database, actor, now, text }: LedgerContext,
  { placementId, mark: { active, why } }: { placementId: string; mark: Mark },
): Promise<void> {
  const last = await database.semesterPlacementEvent.findFirst({
    where: { placementId, kind: "RISK", riskReason: { not: null } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { riskReason: true },
  });
  const kind = active ? "RISK" : "REVIEW";
  await database.semesterPlacementEvent.create({
    data: {
      id: randomUUID(),
      placementId,
      recordedById: actor.id,
      createdAt: now,
      kind,
      narrative: why?.narrative ?? text,
      ...(active
        ? { riskReason: why ? (why.reason ?? null) : (last?.riskReason ?? null) }
        : { reassessment: "RESOLVED" }),
    },
  });
  const saved = await database.semesterPlacement.update({
    where: { id: placementId },
    data: { version: { increment: 1 } },
  });
  const [row] = await withRisk(database, [saved]);
  await database.semesterPlacementRevision.create({
    data: placementRevisionData({ staffUser: actor, now }, { row: row!, action: kind }),
  });
}
