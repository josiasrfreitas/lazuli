import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { BriefcaseBusiness, UserRound } from "lucide-react";
import { AttachmentPanel, InlineSkeleton } from "@lazuli/ui";
import layout from "../students/profile/student-overview.module.css";
import shared from "../students/profile/student-registration.module.css";
import loading from "../students/profile/student-loading.module.css";
import {
  DocumentsHeader,
  DocumentsLoading,
} from "../students/profile/registration-documents-loading";
import { TeacherClassMetricsLoading } from "./teacher-class-metrics-loading";

export function TeacherRegistrationLoading(): ReactElement {
  return (
    <div
      className={layout.registration}
      aria-busy="true"
      aria-label={copyPt.loadingTeachersRegistration}
    >
      <div className={`${layout.registrationFacts} ${loading.surface}`}>
        {[
          {
            title: copyPt.personalData,
            Icon: UserRound,
            labels: [copyPt.fullName, "CPF", copyPt.phone, copyPt.email],
          },
          {
            title: copyPt.contracting,
            Icon: BriefcaseBusiness,
            labels: [copyPt.typeOfLink, copyPt.notes2],
          },
        ].map(({ title, Icon, labels }) => (
          <section key={title} className={shared.section}>
            <div className={shared.sectionHeading}>
              <h2 className={shared.sectionTitle}>
                <Icon aria-hidden="true" />
                {title}
              </h2>
            </div>
            <dl className={shared.facts}>
              {labels.map((label) => (
                <div key={label} className={shared.fact}>
                  <dt>{label}</dt>
                  <dd>
                    <InlineSkeleton className="w-32 max-w-full" />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className={layout.registrationDocuments}>
        <DocumentsHeader pending />
        <DocumentsLoading />
      </div>
    </div>
  );
}

export function TeacherAttachmentsLoading(): ReactElement {
  return (
    <div className={`${loading.surface} rounded-lg`}>
      <AttachmentPanel title={copyPt.attachments} variant="card" busy>
        <div aria-busy="true" aria-label={copyPt.loadingAttachments} className="grid gap-5">
          <InlineSkeleton className="w-4/5" />
          {[0, 1].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4" aria-hidden="true">
              <div className="grid min-w-0 flex-1 gap-2">
                <InlineSkeleton className="w-32 max-w-full" />
                <InlineSkeleton className="w-48 max-w-full" />
              </div>
              <InlineSkeleton shape="block" className="h-8 w-20" />
            </div>
          ))}
          <InlineSkeleton shape="block" className="h-8 w-full" />
        </div>
      </AttachmentPanel>
    </div>
  );
}

export function TeacherClassesPanelLoading(): ReactElement {
  return (
    <section className="grid gap-4" aria-busy="true" aria-label={copyPt.loadingClassesAndSchedule}>
      <InlineSkeleton className="h-8 w-48" />
      <TeacherClassMetricsLoading />
    </section>
  );
}
