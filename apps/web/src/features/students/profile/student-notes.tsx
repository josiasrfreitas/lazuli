"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { NotebookPen, Pencil, Plus } from "lucide-react";
import { Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import type { StudentProfile } from "./logic";
import { RegistrationEditDialog } from "./registration-edit-dialog";
import styles from "./student-overview.module.css";

export function StudentNotes({ profile }: { profile: StudentProfile | undefined }): ReactElement {
  const [editing, setEditing] = useState(false);
  const arrival = useArrival(Boolean(profile));
  return (
    <section
      className={styles.notes}
      aria-labelledby="student-notes-title"
      aria-busy={!profile || undefined}
    >
      <header className={styles.sectionHeading}>
        <h2 id="student-notes-title">
          <NotebookPen aria-hidden="true" /> {copyPt.notes}
        </h2>
        {profile ? (
          <NotesAction
            hasNotes={hasNotes(profile)}
            arrival={arrival}
            onEdit={() => setEditing(true)}
          />
        ) : (
          // The action depends on whether there is a note: hold its place without naming it.
          <span className="flex h-control-sm items-center px-3">
            <InlineSkeleton className="w-32" />
          </span>
        )}
      </header>
      {profile ? <NotesBody profile={profile} arrival={arrival} /> : <NotesLoading />}
      {profile && editing && (
        <RegistrationEditDialog
          profile={profile}
          target="notes"
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}

function hasNotes(profile: StudentProfile): boolean {
  return Boolean(profile.notes?.trim());
}

function NotesAction({
  hasNotes: written,
  arrival,
  onEdit,
}: {
  hasNotes: boolean;
  arrival: string | undefined;
  onEdit: () => void;
}): ReactElement {
  return (
    <span className={arrival}>
      <Button size="sm" variant="ghost" onClick={onEdit}>
        {written ? <Pencil aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {written ? copyPt.edit : copyPt.addAnnotation}
      </Button>
    </span>
  );
}

function NotesBody({
  profile,
  arrival,
}: {
  profile: StudentProfile;
  arrival: string | undefined;
}): ReactElement {
  if (hasNotes(profile)) return <p className={cn(styles.notesText, arrival)}>{profile.notes}</p>;
  return (
    <div className={cn(styles.notesEmpty, arrival)}>
      <NotebookPen aria-hidden="true" />
      <p>{copyPt.aPageForTheCombined}</p>
      <span>{copyPt.registerPreferencesAndUsefulInformationForYourNextContact}</span>
    </div>
  );
}

function NotesLoading(): ReactElement {
  return (
    <div className={styles.notesText} aria-hidden="true">
      <InlineSkeleton className="w-11/12" />
      <br />
      <InlineSkeleton className="w-3/5" />
    </div>
  );
}
