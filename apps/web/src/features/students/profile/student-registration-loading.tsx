import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { RegistrationFactsSections } from "./student-contact";
import styles from "./student-overview.module.css";
import { RegistrationDocumentsLoading } from "./registration-documents-loading";

/** Stands in while the section's code loads; same panels, at their final height. */
export function StudentRegistrationLoading(): ReactElement {
  return (
    <div
      className={styles.registration}
      aria-busy="true"
      aria-label={copyPt.loadingStudentRegistration}
    >
      <section className={styles.registrationFacts}>
        <RegistrationFactsSections profile={undefined} />
      </section>
      <div className={styles.registrationDocuments}>
        <RegistrationDocumentsLoading />
      </div>
    </div>
  );
}
