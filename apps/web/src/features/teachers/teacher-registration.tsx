"use client";
import copyPt from "../../i18n/pt";
import { useEffect, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Pencil, UserRound, BriefcaseBusiness } from "lucide-react";
import { Button } from "@lazuli/ui";
import layout from "../students/profile/student-overview.module.css";
import styles from "../students/profile/student-registration.module.css";
import { useTeacherDocuments } from "./use-teacher-documents";
import { TeacherRecordDocuments } from "./teacher-record-documents";
import { EMPLOYMENT_LABELS } from "./teacher-employment-fields";
import { AREA_LABELS, ROLE_LABELS } from "./employee-labels";
const NOT_INFORMED = copyPt.notReported;
type Teacher = RouterOutputs["teachers"]["profile"];
export function TeacherRegistration({
  teacher,
  onEdit,
  onBusyChange,
}: {
  teacher: Teacher;
  onEdit: () => void;
  onBusyChange: (busy: boolean) => void;
}): ReactElement {
  const documents = useTeacherDocuments(teacher.id);
  useEffect(() => {
    onBusyChange(documents.busy);
    return () => onBusyChange(false);
  }, [documents.busy, onBusyChange]);
  return (
    <div className={layout.registration}>
      <section className={layout.registrationFacts} aria-label={copyPt.registrationInformation}>
        <PersonalDetails teacher={teacher} onEdit={onEdit} />
        <EmploymentDetails teacher={teacher} onEdit={onEdit} />
      </section>
      <div className={layout.registrationDocuments} aria-busy={documents.busy}>
        <TeacherRecordDocuments documents={documents} />
      </div>
    </div>
  );
}

export function PersonalDetails({
  teacher,
  onEdit,
}: {
  teacher: RouterOutputs["employees"]["byId"];
  onEdit?: () => void;
}): ReactElement {
  const profile = teacher.employeeProfile;
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeading}>
        <h2 className={styles.sectionTitle}>
          <UserRound aria-hidden="true" /> {copyPt.personalData}
        </h2>
        {onEdit && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onEdit}
            aria-label={copyPt.editPersonalData}
          >
            <Pencil />
          </Button>
        )}
      </div>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{copyPt.fullName}</dt>
          <dd>{teacher.name}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.cpf}</dt>
          <dd>
            {profile?.cpf?.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/u, "$1.$2.$3-$4") ?? NOT_INFORMED}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.phone}</dt>
          <dd>{profile?.phone || NOT_INFORMED}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.email}</dt>
          <dd>{teacher.email}</dd>
        </div>
      </dl>
    </section>
  );
}

export function EmploymentDetails({
  teacher,
  onEdit,
}: {
  teacher: RouterOutputs["employees"]["byId"];
  onEdit?: () => void;
}): ReactElement {
  const profile = teacher.employeeProfile;
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeading}>
        <h2 className={styles.sectionTitle}>
          <BriefcaseBusiness aria-hidden="true" /> {copyPt.contracting}
        </h2>
        {onEdit && (
          <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={copyPt.editHire}>
            <Pencil />
          </Button>
        )}
      </div>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{copyPt.typeOfLink}</dt>
          <dd>
            {profile?.employmentType
              ? EMPLOYMENT_LABELS[profile.employmentType as keyof typeof EMPLOYMENT_LABELS]
              : NOT_INFORMED}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.area}</dt>
          <dd>{profile?.area ? AREA_LABELS[profile.area] : copyPt.filling}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.jobTitle}</dt>
          <dd>{profile?.jobTitle || NOT_INFORMED}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.accessPaper}</dt>
          <dd>{ROLE_LABELS[teacher.role]}</dd>
        </div>
        <TeachingNotes profile={teacher.teacherProfile} showEmpty={Boolean(onEdit)} />
      </dl>
    </section>
  );
}

function TeachingNotes({
  profile,
  showEmpty,
}: {
  profile: Teacher["teacherProfile"];
  showEmpty: boolean;
}): ReactElement | null {
  const notes = profile?.deletedAt ? null : profile?.notes;
  if (!notes && !showEmpty) return null;
  return (
    <div className={styles.fact} data-wide>
      <dt>{copyPt.notes2}</dt>
      <dd className="whitespace-pre-wrap">{notes || copyPt.noComments}</dd>
    </div>
  );
}
