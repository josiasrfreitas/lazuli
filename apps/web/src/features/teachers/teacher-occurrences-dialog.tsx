"use client";
import copyPt from "../../i18n/pt";
import { StudentAvatar } from "~/components/student-avatar";
import { useState, type ReactElement, type RefObject } from "react";
import Link from "next/link";
import { ArrowUpRight, MessageSquareText, Zap } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import {
  Badge,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  EmptyState,
  Input,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { CATEGORY, OCCURRENCE_STATUS, dateLabel } from "~/features/pedagogical-follow-up/shared";
import { studentFollowUpHref } from "~/features/pedagogical-follow-up/student-navigation";
import styles from "./teacher-occurrences-dialog.module.css";

type Metrics = RouterOutputs["teachers"]["metrics"];
type Occurrence = Metrics["occurrences"][number];

export function TeacherOccurrencesDialog({
  data,
  onClose,
  returnFocus,
}: {
  data: Metrics;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const open = data.occurrences.filter((row) => row.status !== "CLOSED").length;
  const rows = data.occurrences.filter(
    (row) =>
      (filter === "all" ||
        (filter === "open" ? row.status !== "CLOSED" : row.status === "CLOSED")) &&
      normalize(`${row.name} ${row.title} ${CATEGORY[row.category]}`).includes(normalize(search)),
  );
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-3xl" finalFocus={returnFocus}>
          <DialogHeader>
            <DialogTitle>
              <span className={styles.title}>
                <MessageSquareText aria-hidden="true" />
                {copyPt.monitoringOfStudents}
              </span>
            </DialogTitle>
            <DialogDescription>
              {copyPt.eventsCurrentStudentsSemesterLessonOutsideIt}
            </DialogDescription>
          </DialogHeader>
          <OccurrenceFilters
            filter={filter}
            search={search}
            total={data.occurrences.length}
            open={open}
            setFilter={setFilter}
            setSearch={setSearch}
          />
          <DialogBody>
            {rows.length > 0 ? (
              <ul className={styles.list}>
                {rows.map((row) => (
                  <OccurrenceItem key={row.id} row={row} />
                ))}
              </ul>
            ) : (
              <EmptyState
                title={copyPt.everythingsQuietInThisClipping}
                description={copyPt.noIncidentFoundTryAnotherFilterOrName}
              />
            )}
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function OccurrenceItem({ row }: { row: Occurrence }): ReactElement {
  return (
    <li className={styles.item}>
      <header className={styles.identity}>
        <StudentAvatar name={row.name} colorKey={row.studentId} size="md" />
        <div>
          <Link href={`/alunos/${row.studentId}?secao=pedagogico`}>{row.name}</Link>
          <p>
            {row.outsideClass ? copyPt.outOfLesson : copyPt.inLesson}
            {row.date ? ` · ${dateLabel(row.date)}` : ""} · {CATEGORY[row.category]}
          </p>
        </div>
        <Badge variant={occurrenceTone(row.status)}>{OCCURRENCE_STATUS[row.status]}</Badge>
      </header>
      <h3>{row.title}</h3>
      <p className={styles.report}>{row.summary}</p>
      {row.initialResponse && (
        <div className={styles.response}>
          <span>
            <Zap aria-hidden="true" />
            {copyPt.immediateAction}
          </span>
          <p>{row.initialResponse}</p>
        </div>
      )}
      <footer className={styles.footer}>
        <div>
          <span>
            {row.accompanied ? copyPt.withALinkedIntervention : copyPt.noLinkedIntervention}
          </span>
          <small>
            {copyPt.registeredBy2} {row.recordedBy}
          </small>
        </div>
        <Link href={studentFollowUpHref(row.studentId, { kind: "occurrence", id: row.id })}>
          {copyPt.seeFullAccount} <ArrowUpRight aria-hidden="true" />
        </Link>
      </footer>
    </li>
  );
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

function OccurrenceFilters({
  filter,
  search,
  total,
  open,
  setFilter,
  setSearch,
}: {
  filter: string;
  search: string;
  total: number;
  open: number;
  setFilter: (value: string) => void;
  setSearch: (value: string) => void;
}): ReactElement {
  return (
    <div className={styles.toolbar}>
      <SegmentedControl
        size="sm"
        value={filter}
        aria-label={copyPt.filterIncidents}
        onValueChange={(value) => {
          if (value) setFilter(value);
        }}
      >
        <SegmentedControlItem value="all">
          {copyPt.allWithSeparator} {total}
        </SegmentedControlItem>
        <SegmentedControlItem value="open">
          {copyPt.outstandingSeparator} {open}
        </SegmentedControlItem>
        <SegmentedControlItem value="closed">
          {copyPt.closedSeparator} {total - open}
        </SegmentedControlItem>
      </SegmentedControl>
      <Input
        size="sm"
        type="search"
        aria-label={copyPt.searchIncidentPerStudentTitleOrContext}
        placeholder={copyPt.searchStudentOrIncident}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
    </div>
  );
}

function occurrenceTone(status: Occurrence["status"]): "success" | "info" | "warning" {
  if (status === "CLOSED") return "success";
  return status === "FOLLOWING_UP" ? "info" : "warning";
}
