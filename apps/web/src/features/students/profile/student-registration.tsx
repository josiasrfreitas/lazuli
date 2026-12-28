"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import type { StudentProfile } from "./logic";
import type { RegistrationEditTarget } from "./registration-editor";
import { RegistrationFactsSections } from "./student-contact";
import { RegistrationEditDialog } from "./registration-edit-dialog";
import { useStaffAccess } from "~/lib/staff-access-context";
import { Button } from "@lazuli/ui";
import { DeleteStudentDialog } from "./delete-student-dialog";
import { RegistrationDocuments } from "./registration-documents";
import styles from "./student-overview.module.css";

export function StudentRegistrationSection({
  studentId,
  profile,
  onBusyChange,
}: {
  studentId: string;
  /** Absent while the record loads; documents are read alongside it. */
  profile: StudentProfile | undefined;
  onBusyChange: (busy: boolean) => void;
}): ReactElement {
  const [editing, setEditing] = useState<RegistrationEditTarget | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  return (
    <div className={styles.registration}>
      <section
        className={styles.registrationFacts}
        aria-label={copyPt.registrationInformation}
        aria-busy={!profile || undefined}
      >
        <RegistrationFactsSections profile={profile} onEdit={setEditing} />
        {profile && <DeleteStudent profile={profile} />}
      </section>
      <div className={styles.registrationDocuments} aria-busy={uploadBusy}>
        <RegistrationDocuments
          studentId={studentId}
          onBusyChange={(busy) => {
            setUploadBusy(busy);
            onBusyChange(busy);
          }}
        />
      </div>
      {profile && editing && (
        <RegistrationEditDialog
          profile={profile}
          target={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Kept quiet at the end of the record: it is for mistakes, not for students who leave. */
function DeleteStudent({ profile }: { profile: StudentProfile }): ReactElement | null {
  const [open, setOpen] = useState(false);
  if (!useStaffAccess().can("student-removal")) return null;
  return (
    <div className="grid justify-items-start gap-1 border-t py-5">
      <Button variant="link" size="inline" onClick={() => setOpen(true)}>
        {copyPt.deleteStudentAction}
      </Button>
      <p className="text-caption text-muted-foreground">{copyPt.deleteStudentHint}</p>
      {open && (
        <DeleteStudentDialog
          studentId={profile.id}
          studentName={profile.contact.fullName}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
