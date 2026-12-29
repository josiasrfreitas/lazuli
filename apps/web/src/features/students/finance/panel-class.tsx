"use client";
import { useState, type ReactElement } from "react";
import { stayOutside, type LedgerEnrollment, type ClassStay } from "@lazuli/domain/student-ledger";
import { usePlannedClass } from "~/features/continuity/planned-class";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ClassPick, useRooms } from "./class-pick";
import { PlannedClass } from "./enrollment-ways";
import { DateBox, Field } from "./inputs";
import { Panel } from "./panel";
import { StageOf } from "./sheet-class";
import { firstDayIn } from "./sheet-state";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { enrollmentTitle } from "./texts";
import type { Ledger } from "./use-ledger-saving";
import styles from "./panel.module.css";

type Chosen = { classId: string; from: string | null; stageId: string };

/** Who chooses now starts now, unless the enrollment or the class only starts later. */
function dayToEnter(
  { start, end }: LedgerEnrollment,
  { opensOn = start, today }: { opensOn: string | undefined; today: string },
): string {
  const first = firstDayIn({ opensOn }, start);
  return first < today && today <= end ? today : first;
}

function missingIn(
  stay: ClassStay,
  { enrollment, lacksStage }: { enrollment: LedgerEnrollment; lacksStage: boolean },
): string {
  const outside = stayOutside(stay, enrollment);
  if (outside) return outside.message;
  return lacksStage ? copyPt.ledgerMissingStage : "";
}

function useFirstClass(enrollment: LedgerEnrollment): {
  rooms: ReturnType<typeof useRooms>;
  chosen: Chosen;
  choose: (patch: Partial<Chosen>) => void;
  asksStage: boolean;
  from: string;
  stay: ClassStay | undefined;
  /** Why it cannot be saved yet. */
  missing: string;
  next: Ledger | null;
} {
  const { today } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const { id, start, end } = enrollment;
  const rooms = useRooms({ start, end });
  const [chosen, setChosen] = useState<Chosen>({ classId: "", from: null, stageId: "" });
  const option = rooms.find(({ key }) => key === chosen.classId);
  const room = option?.room;
  const asksStage = room?.scheduleType === "PERSONALIZED";
  const from = chosen.from ?? dayToEnter(enrollment, { opensOn: room?.opensOn, today });
  const stay = option && { id: newId(0), classId: option.key, name: option.name, from, to: null };
  const lacksStage = asksStage && !chosen.stageId;
  const missing = stay ? missingIn(stay, { enrollment, lacksStage }) : "";
  const next = stay ? withClass(ledger, { id, stay }) : null;
  useProposal(missing ? null : next);
  return {
    rooms,
    chosen,
    choose: (patch) => setChosen((now) => ({ ...now, ...patch })),
    asksStage,
    from,
    stay,
    missing,
    next,
  };
}
const withClass = (ledger: Ledger, { id, stay }: { id: string; stay: ClassStay }): Ledger => ({
  ...ledger,
  enrollments: ledger.enrollments.map((row) => (row.id === id ? { ...row, classes: [stay] } : row)),
});

/** The first class of an enrollment that has none, chosen here and saved to this enrollment. */
export function ClassPanel({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const { studentId } = ledger;
  const planned = usePlannedClass(studentId);
  const { rooms, chosen, choose, asksStage, from, stay, missing, next } = useFirstClass(enrollment);
  const { id } = enrollment;
  const title = enrollmentTitle(enrollment, ledger);
  if (planned)
    return (
      <Panel note={title} title={copyPt.chooseClass}>
        <section className={styles.part}>
          <PlannedClass {...planned} />
        </section>
      </Panel>
    );
  const submit = (): void => {
    if (!stay || !next) return;
    save(next, {
      text: formatMessage(copyPt.ledgerDidChooseClass, title, stay.name, date(from)),
      after: () => open({ kind: "enrollment", id }),
      extras: {
        sheet: {
          enrollmentId: id,
          agreedOn: today,
          ...(asksStage && { stages: [{ stayId: stay.id, stageId: chosen.stageId }] }),
        },
      },
    });
  };
  return (
    <Panel
      action={copyPt.saveTransferToReview}
      note={title}
      onSubmit={submit}
      ready={stay !== undefined && !missing && planned !== undefined}
      saves
      sentence={missing}
      title={copyPt.chooseClass}
    >
      <Field label={copyPt.class} wide>
        {(field) => (
          <ClassPick
            id={field}
            onChange={(classId) => choose({ classId, stageId: "" })}
            options={rooms}
            value={chosen.classId}
          />
        )}
      </Field>
      {asksStage ? (
        <StageOf onChange={(stageId) => choose({ stageId })} value={chosen.stageId} />
      ) : null}
      {stay ? (
        <Field label={copyPt.ledgerInClassSince}>
          {(field) => (
            <DateBox id={field} onCommit={(day) => choose({ from: day || null })} value={from} />
          )}
        </Field>
      ) : null}
    </Panel>
  );
}
