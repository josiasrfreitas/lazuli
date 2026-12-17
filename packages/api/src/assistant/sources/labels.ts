import { dateLength, type References } from "./contract.js";

export function semesterLabel(period: { name: string; startDate: Date; endDate: Date }): string {
  if (/^[0-9]{4}\.[12]$/u.test(period.name)) return period.name;
  return [period.startDate, period.endDate]
    .map((date) => date.toISOString().slice(0, dateLength))
    .join(" a ");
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
  if (/^(?=.*[a-zA-Z0-9])[a-zA-Z0-9._-]{1,12}$/u.test(stage.internalCode))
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
