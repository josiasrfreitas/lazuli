"use client";
import { useState, type ReactElement } from "react";
import { evaluateStaffAccess } from "@lazuli/auth/roles";
import { Badge, Button, DetailHeader, ToastAlert } from "@lazuli/ui";
import { ArrowUpRight, KeyRound, Paperclip, Pencil } from "lucide-react";
import { IntentLink } from "~/components/intent-link";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";
import layout from "../students/profile/student-overview.module.css";
import styles from "../students/profile/student-registration.module.css";
import { AREA_LABELS, ROLE_LABELS } from "./employee-labels";
import type { Employee } from "./teacher-form";
import { TeacherDialog } from "./teacher-dialog";
import { EMPLOYMENT_LABELS } from "./teacher-employment-fields";
import { TeacherPhoto } from "./teacher-photo";
import { PersonalDetails, TeachingNotes } from "./teacher-registration";
import motion from "./teacher-form.module.css";

export function EmployeePage({ id }: { id: string }): ReactElement {
  const [editing, setEditing] = useState(false);
  const query = trpc.employees.byId.useQuery({ id }, { retry: false });
  const employee = query.data;
  if (!employee || query.error?.data?.code === "NOT_FOUND")
    return (
      <div className={motion.enter}>
        {query.error ? (
          <ToastAlert variant="destructive">
            {query.error.message}
            <Button variant="secondary" onClick={() => void query.refetch()}>
              {copyPt.tryAgain2}
            </Button>
          </ToastAlert>
        ) : (
          <p role="status">{copyPt.openingARecord}</p>
        )}
      </div>
    );
  return (
    <div className="p-4 sm:p-6">
      <div className={motion.enter} key={id}>
        <EmployeeHeader employee={employee} onEdit={() => setEditing(true)} />
        <div className={motion.employeeFacts}>
          <div className={layout.registrationFacts}>
            <PersonalDetails teacher={employee} />
          </div>
          <div className={layout.registrationFacts}>
            <EmployeeAccess employee={employee} />
          </div>
        </div>
        <EmployeeFiles id={id} />
      </div>
      {editing && (
        <TeacherDialog employeeRecord teacher={employee} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function EmployeeFiles({ id }: { id: string }): ReactElement | null {
  const query = trpc.teachers.files.useQuery({ id }, { staleTime: 60_000 });
  const files = query.data?.filter((file) => file.kind !== "PHOTO");
  if (query.error)
    return (
      <ToastAlert variant="destructive">
        {copyPt.couldNotLoadAttachments}
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (!files?.length) return null;
  return (
    <section className={motion.files} aria-label={copyPt.attachments}>
      <h2 className={styles.sectionTitle}>
        <Paperclip />
        {copyPt.attachments}
      </h2>
      <ul className="mt-2 grid gap-2">
        {files.map((file) => (
          <li key={file.id}>
            <a
              className="wrap-anywhere text-interactive hover:underline"
              href={`/api/teacher-files/${file.id}`}
              target="_blank"
              rel="noreferrer"
            >
              {file.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function employeeSummary(employee: Employee): string {
  const profile = employee.employeeProfile;
  const contract = profile?.employmentType;
  return [
    profile?.jobTitle,
    profile?.area && AREA_LABELS[profile.area],
    contract && EMPLOYMENT_LABELS[contract as keyof typeof EMPLOYMENT_LABELS],
  ]
    .filter(Boolean)
    .join(" · ");
}

function EmployeeHeader({
  employee,
  onEdit,
}: {
  employee: Employee;
  onEdit: () => void;
}): ReactElement {
  const summary = employeeSummary(employee);
  const enabled = evaluateStaffAccess(employee).allowed;
  return (
    <DetailHeader
      size="sm"
      title={employee.name}
      leading={<TeacherPhoto id={employee.id} name={employee.name} subjectLabel="colaborador" />}
      metadata={
        <Badge variant={enabled ? "success" : "neutral"}>
          {enabled ? "Com acesso" : "Sem acesso"}
        </Badge>
      }
      actions={
        <Button size="compact-responsive" onClick={onEdit}>
          <Pencil />
          {copyPt.editDetails}
        </Button>
      }
    >
      <p className="wrap-anywhere text-muted-foreground">
        {summary || "Dados de contratação não informados"}
      </p>
    </DetailHeader>
  );
}

function EmployeeAccess({ employee }: { employee: Employee }): ReactElement {
  const profile = employee.teacherProfile;
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>
        <KeyRound aria-hidden="true" />
        {copyPt.accessToTheSystem}
      </h2>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{copyPt.accessPaper}</dt>
          <dd>{ROLE_LABELS[employee.role]}</dd>
        </div>
        <div className={styles.fact}>
          <dt>{copyPt.teacherProfile}</dt>
          <dd>
            {profile && !profile.deletedAt ? (
              <IntentLink
                className="inline-flex items-center gap-1 text-interactive hover:underline"
                href={`/professores/${employee.id}`}
              >
                Ver perfil docente <ArrowUpRight className="size-4" aria-hidden="true" />
              </IntentLink>
            ) : (
              copyPt.noProfile
            )}
          </dd>
        </div>
        <TeachingNotes profile={profile} showEmpty={false} />
      </dl>
    </section>
  );
}
