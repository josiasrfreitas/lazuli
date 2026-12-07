"use client";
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
export function ChamadaEntry({
  data,
  declarations,
}: {
  data: ClassRecord;
  declarations: number;
}): ReactElement | null {
  if (data.session.cancelled) return null;
  const recorded = attendanceRecorded(data);
  const present = data.snapshot.entries.filter((row) => row.status === "PRESENT").length;
  const absent = data.snapshot.entries.length - present;
  let summary = "Abra a chamada para marcar a turma ou receber confirmações pelo QR Code.";
  if (recorded)
    summary = `${present} ${present === 1 ? "presente" : "presentes"} · ${absent} ${absent === 1 ? "falta" : "faltas"}`;
  else if (declarations > 0)
    summary = `${declarations} ${declarations === 1 ? "aluno confirmou" : "alunos confirmaram"} pelo QR Code ou link.`;
  else if (data.snapshot.entries.length > 0)
    summary = `${data.snapshot.entries.length} ${data.snapshot.entries.length === 1 ? "aluno" : "alunos"} na lista. Marque a turma ou abra o QR Code.`;
  const Icon = recorded ? ClipboardCheck : ClipboardList;
  return (
    <section className={styles.entry} data-recorded={recorded} aria-label="Chamada da aula">
      <span className={styles.icon} aria-hidden="true">
        <Icon className="size-5" />
      </span>
      <div className={styles.text}>
        <h3 className={styles.title}>{recorded ? "Chamada registrada" : "Chamada"}</h3>
        <p className={styles.summary}>{summary}</p>
      </div>
      <Button
        variant={recorded ? "secondary" : "primary"}
        size="compact-responsive"
        nativeButton={false}
        render={<Link href={`/professor/agenda/${data.session.id}/chamada`} />}
      >
        {recorded ? "Ver chamada" : "Fazer chamada"}
      </Button>
    </section>
  );
}
