"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useEffect, useState } from "react";
import { LanguageToggle } from "~/i18n/language-toggle";
import { ProjectionCode } from "./projection-code";
import styles from "./projection.module.css";

export function AttendanceProjectionPreview(): ReactJSX.Element {
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(`${globalThis.location.origin}/presenca/previa${globalThis.location.search}`);
  }, []);
  return (
    <main className={styles.page}>
      <div className={styles.layout}>
        <div className={styles.copy}>
          <LanguageToggle />
          <p className={styles.className}>{copyPt.essentials1Prior}</p>
          <h1 className={styles.title}>{copyPt.confirmYourAttendance}</h1>
          <p className={styles.instruction}>{copyPt.pointCameraPhoneFindNameConfirm}</p>
          <p className={styles.footnote}>
            {copyPt.previaFictitiousDataNoRealAttendanceWillBeRecorded}
          </p>
        </div>
        {url && <ProjectionCode url={url} title={copyPt.demoAttendanceQrCode} />}
      </div>
    </main>
  );
}
