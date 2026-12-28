import {
  aliasPattern,
  dateLength,
  normalize,
  type ReadContext,
  type References,
} from "./contract.js";

export function semesterLabel(period: { name: string; startDate: Date; endDate: Date }): string {
  if (/^[0-9]{4}\.[12]$/u.test(period.name)) return period.name;
  return [period.startDate, period.endDate]
    .map((date) => date.toISOString().slice(0, dateLength))
    .join(" a ");
}

/**
 * Staff write this text freely. It leaves the read only without a known personal name, an alias
 * or a run of digits long enough for a phone or a document.
 */
export function describedCharge(
  references: References,
  description: string | null | undefined,
): string | null {
  if (!description) return null;
  const unsafe =
    aliasPattern.test(description) ||
    /@|(?:\d[\s()./-]*){7}/u.test(description) ||
    (references.containsName?.(description) ?? true);
  return unsafe ? null : description;
}

type Stage = { id: string; internalCode: string };
type Track = { id: string; name: string; productLine: { key: string } };

// Use the conversation's existing stable, unique reference for each catalog ID.
// Only its ordinal may reach a label, even for an untrusted reference adapter.
function ordinal(references: References, id: string): string {
  const number = /^REF_(\d+)$/u.exec(references.token(id))?.[1];
  if (!number) throw new Error("Invalid catalog reference");
  return number;
}

export function stageLabel(references: References, stage: Stage | null | undefined): string | null {
  if (!stage) return null;
  if (
    !aliasPattern.test(stage.internalCode) &&
    /^(?=.*[a-zA-Z])[a-zA-Z0-9._-]{1,12}$/u.test(stage.internalCode) &&
    !references.containsName?.(stage.internalCode)
  )
    return stage.internalCode;
  return "Estágio sem código " + ordinal(references, stage.id);
}

// Track has no code. Only a fixed catalog label or a conversation ordinal may leave the read.
export async function trackLabeler(
  references: References,
): Promise<(track?: Track) => string | null> {
  // The database entry point initializes the client. Load only inside a read.
  const { COURSE_CATALOG } = await import("@lazuli/db");
  return (track) => {
    if (!track) return null;
    const line = COURSE_CATALOG.find((item) => item.key === track.productLine.key);
    return (
      line?.tracks.find((item) => item.name === track.name)?.name ??
      "Trilha " + ordinal(references, track.id)
    );
  };
}

type StageId = string | null | undefined;
export type CatalogLabels = {
  stage(id: StageId): string | null;
  track(id: StageId): string | null;
};

function duplicates(values: string[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return repeated;
}

// Resolve collisions over the same catalog snapshot even when a date or student
// filter leaves a single occurrence. Allocate references only for requested rows.
export async function catalogLabels({
  tx,
  references,
  stageCodes,
}: ReadContext): Promise<CatalogLabels> {
  const rows = await tx.stage.findMany({
    select: {
      id: true,
      internalCode: true,
      name: true,
      track: { select: { id: true, name: true, productLine: { select: { key: true } } } },
    },
  });
  const trackLabel = await trackLabeler(references);
  const stages = new Map(rows.map((row) => [row.id, row]));
  const codes = rows.map((row) => normalize(row.internalCode));
  for (const code of codes) stageCodes.add(code);
  const repeated = duplicates(codes);
  const sameTrack = duplicates(rows.map((row) => row.track.id + normalize(row.internalCode)));
  return {
    track: (id) => trackLabel(id ? stages.get(id)?.track : undefined),
    stage(id) {
      if (!id) return null;
      const row = stages.get(id);
      if (!row) throw new Error("Missing stage");
      const value = stageLabel(references, row);
      const key = normalize(row.internalCode);
      if (value !== row.internalCode || !repeated.has(key)) {
        references.stages.set(value!, row.name);
        return value;
      }
      const suffix = sameTrack.has(row.track.id + key) ? " · " + ordinal(references, row.id) : "";
      const qualified = value + " · " + trackLabel(row.track) + suffix;
      references.stages.set(qualified, row.name);
      return qualified;
    },
  };
}
