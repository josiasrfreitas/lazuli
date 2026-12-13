"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ClipboardCheck, ClipboardList } from "lucide-react";
import { Button } from "@lazuli/ui";
import type { ClassRecord } from "~/features/class-records/shared";
import styles from "./chamada-entry.module.css";

/** True once the lesson's attendance has been confirmed by the teacher. */
export function attendanceRecorded(data: Pick<ClassRecord, "version" | "attendanceOnly">): boolean {
  return data.version > 0 || data.attendanceOnly;
}

/**
 * Teacher entry to the attendance page from the lesson dialog. Before confirmation it carries
 * the screen's primary action; afterwards it summarises the result and offers a review.
 */
function plural(count: number, [one, many]: [string, string]): string {
  return `${count} ${count === 1 ? one : many}`;
}

function chamadaSummary(
  data: ClassRecord,
  { recorded, declarations }: { recorded: boolean; declarations: number },
): string {
  const entries = data.snapshot.entries.length;
  if (recorded) {
    const present = data.snapshot.entries.filter((row) => row.status === "PRESENT").length;
    return `${plural(present, ["presente", "presentes"])} · ${plural(entries - present, ["falta", "faltas"])}`;
  }
  if (declarations > 0)
    return formatMessage(
      copyPt.formatViaQrCodeOrLink,
      plural(declarations, [copyPt.studentConfirmed, copyPt.studentsConfirmed]),
    );
  if (entries > 0)
    return formatMessage(
      copyPt.formatOnTheListTakeAttendanceOrOpenTheQr,
      plural(entries, ["aluno", "alunos"]),
    );
  return copyPt.openAttendanceScheduleClassOrReceiveConfirmationsQrCode;
}

export function ChamadaEntry({
  data,
  declarations,
}: {
  data: ClassRecord;
  declarations: number;
}): ReactElement | null {
  if (data.session.cancelled) return null;
  const recorded = attendanceRecorded(data);
  const summary = chamadaSummary(data, { recorded, declarations });
  const Icon = recorded ? ClipboardCheck : ClipboardList;
  return (
    <section className={styles.entry} data-recorded={recorded} aria-label={copyPt.lessonAttendance}>
      <span className={styles.icon} aria-hidden="true">
        <Icon className="size-5" />
      </span>
      <div className={styles.text}>
        <h3 className={styles.title}>
          {recorded ? copyPt.registeredAttendance : copyPt.attendance2}
        </h3>
        <p className={styles.summary}>{summary}</p>
      </div>
      <Button
        variant={recorded ? "secondary" : "primary"}
        size="compact-responsive"
        nativeButton={false}
        render={<Link href={`/professor/agenda/${data.session.id}/chamada`} />}
      >
        {recorded ? copyPt.viewAttendance : copyPt.makeAttendance}
      </Button>
    </section>
  );
}
