import copyPt from "../../i18n/pt";
import type { ReactNode, ReactElement } from "react";
import { LanguageToggle } from "~/i18n/language-toggle";
import styles from "./student-frame.module.css";

export function StudentAttendanceFrame({
  children,
  lesson,
}: {
  children: ReactNode;
  lesson?: { className: string; startTime: string; endTime: string } | undefined;
}): ReactElement {
  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <header className={styles.brand}>
          <img src="/brand/lazuli-symbol-small-mono-navy.svg" alt="" className="dark:hidden" />
          <img
            src="/brand/lazuli-symbol-small-mono-white.svg"
            alt=""
            className="hidden dark:block"
          />
          <span className="mr-auto">{copyPt.lazuli}</span>
          <LanguageToggle />
        </header>
        <section className={styles.lesson} aria-labelledby="attendance-title">
          <h1 id="attendance-title">{copyPt.confirmYourAttendance}</h1>
          {lesson && (
            <>
              <p className={styles.lessonName}>{lesson.className}</p>
              <p className={styles.lessonTime}>
                {copyPt.lessonAt} {lesson.startTime} {copyPt.atTime} {lesson.endTime}
              </p>
            </>
          )}
        </section>
        <section className={styles.sheet}>{children}</section>
      </div>
    </main>
  );
}
