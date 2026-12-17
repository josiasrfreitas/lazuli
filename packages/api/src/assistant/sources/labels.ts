import { dateLength } from "./contract.js";

export function semesterLabel(period: { name: string; startDate: Date; endDate: Date }): string {
  if (/^[0-9]{4}\.[12]$/u.test(period.name)) return period.name;
  return [period.startDate, period.endDate]
    .map((date) => date.toISOString().slice(0, dateLength))
    .join(" a ");
}

type Track = { name: string; productLine: { key: string } };
type Labels = {
  stage: (code: string | undefined) => string | null;
  track: (track: Track | undefined) => string | null;
};

// Track has no code. Match its catalog key (product line + name) and emit only
// the fixed catalog label. Custom tracks and editable stage codes fail closed.
export async function catalogLabels(): Promise<Labels> {
  // The database entry point initializes the client. Load only inside a read.
  const { COURSE_CATALOG } = await import("@lazuli/db");
  const codes = new Set(
    COURSE_CATALOG.flatMap((line) =>
      line.tracks.flatMap((track) => track.stages.map((item) => item.internalCode)),
    ),
  );
  return {
    stage: (code) => (code && codes.has(code) ? code : null),
    track: (track) =>
      COURSE_CATALOG.find((line) => line.key === track?.productLine.key)?.tracks.find(
        (item) => item.name === track?.name,
      )?.name ?? null,
  };
}
