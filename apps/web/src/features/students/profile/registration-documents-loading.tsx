import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Camera, FileText, FolderOpen, House, IdCard, Plus, UsersRound } from "lucide-react";
import { InlineSkeleton, useArrival } from "@lazuli/ui";
import { DOCUMENTS } from "~/features/student-documents/model";
import { RegistrationDocumentLoading } from "./registration-document-preview";
import styles from "./student-registration.module.css";
export const DOCUMENT_LABELS = {
  student: copyPt.student,
  guardian: copyPt.guardian,
  residence: copyPt.residence,
  photo: copyPt.photo,
  payment: copyPt.payment,
};
export const DOCUMENT_ICONS = {
  student: IdCard,
  guardian: UsersRound,
  residence: House,
  photo: Camera,
  payment: FileText,
};
export function RegistrationDocumentsLoading(): ReactElement {
  return (
    <section
      className={styles.documents}
      aria-label={copyPt.loadingStudentDocuments}
      aria-busy="true"
    >
      <DocumentsHeader pending />
      <DocumentsLoading />
    </section>
  );
}

export function DocumentsHeader({
  pending,
  count,
}: {
  pending: boolean;
  count?: number | undefined;
}): ReactElement {
  const arrival = useArrival(!pending);
  return (
    <header className={styles.documentHeader}>
      <h3>
        <FolderOpen aria-hidden="true" />
        {copyPt.documents}
      </h3>
      {pending ? (
        <span className={styles.count}>
          <InlineSkeleton className="w-16" />
        </span>
      ) : (
        count !== undefined && (
          <span className={styles.count}>
            <span className={arrival}>
              {count} {count === 1 ? "arquivo" : "arquivos"}
            </span>
          </span>
        )
      )}
    </header>
  );
}
export function DocumentsLoading(): ReactElement {
  return (
    <div className={styles.documents}>
      <div className={styles.documentSelector}>
        {DOCUMENTS.filter((document) => document.id !== "payment").map((document) => {
          return (
            <div key={document.id} className={styles.choiceSkeleton}>
              <span className={styles.choicePlaceholder}>
                <InlineSkeleton shape="block" className="size-6" />
              </span>
              <span className={styles.choiceLabel}>{DOCUMENT_LABELS[document.id]}</span>
              <span className={styles.choiceStatus}>
                <InlineSkeleton className="h-2 w-12" />
              </span>
            </div>
          );
        })}
        <div className={styles.choiceSkeleton}>
          <span className={styles.choicePlaceholder}>
            <Plus aria-hidden="true" />
          </span>
          <span className={styles.choiceLabel}>{copyPt.add}</span>
        </div>
      </div>
      <div className={styles.documentStage} data-loading="true">
        <div className={styles.previewTitle} aria-hidden="true">
          <h4>
            <InlineSkeleton className="w-40" />
          </h4>
          <span className={styles.documentStatus}>
            <InlineSkeleton className="w-16" />
          </span>
        </div>
        <div className={styles.preview} data-loading="true">
          <RegistrationDocumentLoading />
        </div>
        <div className={styles.documentActions} aria-hidden="true">
          <InlineSkeleton className="w-28" />
        </div>
      </div>
    </div>
  );
}
