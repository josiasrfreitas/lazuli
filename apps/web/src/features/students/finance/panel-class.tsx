"use client";
import { useState, type ReactElement } from "react";
import { stayOutside, type LedgerEnrollment } from "@lazuli/domain/student-ledger";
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
import styles from "./panel.module.css";

type Chosen = { classId: string; from: string | null; stageId: string };

/** The first class of an enrollment that has none, chosen here and saved to this enrollment. */
export function ClassPanel({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const planned = usePlannedClass(ledger.studentId);
  const newId = useNewIds();
  const { id, start, end } = enrollment;
  const rooms = useRooms({ start, end });
  const [chosen, setChosen] = useState<Chosen>({ classId: "", from: null, stageId: "" });
  const option = rooms.find(({ key }) => key === chosen.classId);
  const asksStage = option?.room?.scheduleType === "PERSONALIZED";
  // Who chooses now starts now, unless the enrollment or the class only starts later.
  const first = firstDayIn({ opensOn: option?.room?.opensOn ?? start }, start);
  const suggested = first < today && today <= end ? today : first;
  const from = chosen.from ?? suggested;
  const stay = option && { id: newId(0), classId: option.key, name: option.name, from, to: null };
  const outside = stay && stayOutside(stay, enrollment);
  const ready = stay !== undefined && !outside && !(asksStage && !chosen.stageId);
  const next = stay && {
    ...ledger,
    enrollments: ledger.enrollments.map((row) =>
      row.id === id ? { ...row, classes: [stay] } : row,
    ),
  };
  useProposal(ready && next ? next : null);
  const title = enrollmentTitle(enrollment);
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
    save(
      next,
      formatMessage(copyPt.ledgerDidChooseClass, title, stay.name, date(from)),
      () => open({ kind: "enrollment", id }),
      {
        sheet: {
          enrollmentId: id,
          agreedOn: today,
          ...(asksStage && { stages: [{ stayId: stay.id, stageId: chosen.stageId }] }),
        },
      },
    );
  };
  let sentence = "";
  if (outside) sentence = outside.message;
  else if (stay && !ready) sentence = copyPt.ledgerMissingStage;
  return (
    <Panel
      action={copyPt.saveTransferToReview}
      note={title}
      onSubmit={submit}
      ready={ready && planned !== undefined}
      saves
      sentence={sentence}
      title={copyPt.chooseClass}
    >
      <Field label={copyPt.class} wide>
        {(field) => (
          <ClassPick
            id={field}
            onChange={(classId) => setChosen((now) => ({ ...now, classId, stageId: "" }))}
            options={rooms}
            value={chosen.classId}
          />
        )}
      </Field>
      {asksStage ? (
        <StageOf
          onChange={(stageId) => setChosen((now) => ({ ...now, stageId }))}
          value={chosen.stageId}
        />
      ) : null}
      {option ? (
        <Field label={copyPt.ledgerInClassSince}>
          {(field) => (
            <DateBox
              id={field}
              onCommit={(day) => setChosen((now) => ({ ...now, from: day || null }))}
              value={from}
            />
          )}
        </Field>
      ) : null}
    </Panel>
  );
}
