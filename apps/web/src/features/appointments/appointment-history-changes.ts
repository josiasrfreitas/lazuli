import copyPt from "../../i18n/pt";
import type { AppointmentSnapshot } from "@lazuli/validators";

export type AppointmentChange = { label: string; before: string; after: string };
const statuses = {
  SCHEDULED: copyPt.scheduled,
  ATTENDED: copyPt.completed2,
  NO_SHOW: copyPt.noShow,
  CANCELLED: copyPt.cancelled,
};
const purposes = {
  MAKEUP: copyPt.missingMakeupLesson,
  PPT_COMPLEMENT: copyPt.pptAddOn,
  REINFORCEMENT: copyPt.tutoring,
  ASSESSMENT: copyPt.assessment,
};
const fields: { label: string; value: (row: AppointmentSnapshot) => string | null }[] = [
  { label: copyPt.status, value: (row) => statuses[row.status] },
  { label: copyPt.purpose, value: (row) => purposes[row.purpose] },
  {
    label: copyPt.format,
    value: (row) => (row.format === "IN_PERSON" ? copyPt.inPerson : copyPt.online),
  },
];

/** Show value transitions only for enumerated fields; other edits are represented by the event. */
export function appointmentChanges(
  previous: AppointmentSnapshot,
  current: AppointmentSnapshot,
): AppointmentChange[] {
  const changes = fields.flatMap(({ label, value }) => {
    const before = value(previous) || copyPt.notReported;
    const after = value(current) || copyPt.notReported;
    return before === after ? [] : [{ label, before, after }];
  });
  return changes;
}
