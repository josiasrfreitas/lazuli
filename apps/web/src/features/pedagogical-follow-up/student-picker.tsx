"use client";
import copyPt from "../../i18n/pt";
import { useDeferredValue, useState, type ReactNode } from "react";
import { ChevronRight, Search } from "lucide-react";
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  Input,
} from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { trpc } from "~/lib/trpc";
import styles from "./occurrence-log.module.css";

export type PickedStudent = { id: string; name: string };
const normalizeSearchText = (value: string): string =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

/** First step of an after-the-fact occurrence: who was it about? Current students only. */
export function StudentPicker({
  onPick,
  onClose,
}: {
  onPick: (student: PickedStudent) => void;
  onClose: () => void;
}): ReactNode {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const students = trpc.teacherWorkspace.students.useQuery();
  const needle = normalizeSearchText(deferred);
  const rows = (students.data ?? [])
    .filter((row) => row.current)
    .filter(
      (row) =>
        !needle ||
        normalizeSearchText(row.name).includes(needle) ||
        row.classes.some((item) => normalizeSearchText(item.name).includes(needle)),
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className="max-h-[min(40rem,calc(100dvh-2rem))]"
          initialFocus={() => document.querySelector<HTMLElement>("#occurrence-student-search")}
        >
          <DialogHeader>
            <DialogTitle>{copyPt.logIncident}</DialogTitle>
            <DialogDescription>{copyPt.whichStudent}</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid h-[min(28rem,calc(100dvh-12rem))] min-h-0 grid-rows-[auto_minmax(0,1fr)] content-start gap-3">
            <div className={styles.search}>
              <Search aria-hidden="true" className={styles.searchIcon} />
              <Input
                id="occurrence-student-search"
                type="search"
                aria-label={copyPt.searchStudents}
                placeholder={copyPt.studentOrClassName}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <PickerList
              pending={students.isPending}
              failed={students.isError}
              rows={rows}
              onPick={onPick}
            />
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function PickerList({
  pending,
  failed,
  rows,
  onPick,
}: {
  pending: boolean;
  failed: boolean;
  rows: { id: string; name: string; classes: { id: string; name: string }[] }[];
  onPick: (student: PickedStudent) => void;
}): ReactNode {
  if (pending) return <p className={styles.pickerState}>{copyPt.carryingYourStudents}</p>;
  if (failed)
    return (
      <p className={styles.pickerState} role="alert">
        {copyPt.couldnTLoadYourStudents}
      </p>
    );
  if (rows.length === 0) return <p className={styles.pickerState}>{copyPt.noStudentFound2}</p>;
  return (
    <ul className={styles.pickerList} aria-label={copyPt.yourStudents}>
      {rows.map((row) => (
        <li key={row.id}>
          <button
            type="button"
            className={styles.pickerRow}
            onClick={() => onPick({ id: row.id, name: row.name })}
          >
            <StudentAvatar name={row.name} colorKey={row.id} />
            <span className={styles.rowBody}>
              <span className={styles.rowTitle}>{row.name}</span>
              <span className={styles.rowMeta}>
                {row.classes.map((item) => item.name).join(" · ") || copyPt.individualAppointment}
              </span>
            </span>
            <ChevronRight aria-hidden="true" className={styles.chevron} />
          </button>
        </li>
      ))}
    </ul>
  );
}
