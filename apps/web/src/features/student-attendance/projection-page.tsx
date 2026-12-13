"use client";
import copyPt from "../../i18n/pt";
import { useEffect, useState, type ReactElement } from "react";
import { Alert } from "@lazuli/ui";
import { attendanceTokenSchema } from "@lazuli/validators";
import { LanguageToggle } from "~/i18n/language-toggle";
import { trpc } from "~/lib/trpc";
import { ProjectionCode } from "./projection-code";
import { useDocumentVisible } from "./use-media-query";
import styles from "./projection.module.css";
const PROJECTION_POLL_MS = 3000;
const SECOND_MS = 1000;
const SECONDS_PER_MINUTE = 60;

export function AttendanceProjectionPage(): ReactElement {
  const [token, setToken] = useState("");
  useEffect(() => {
    const read = (): void => setToken(globalThis.location.hash.slice(1));
    read();
    globalThis.addEventListener("hashchange", read);
    return () => globalThis.removeEventListener("hashchange", read);
  }, []);
  const valid = attendanceTokenSchema.safeParse({ token }).success;
  return (
    <main className={styles.page}>
      {valid ? (
        <ProjectionContent key={token} token={token} />
      ) : (
        <ProjectionLayout>
          <Alert className="max-w-xl text-foreground">
            {copyPt.openTheProjectionAccessSharedByTheTeacher}
          </Alert>
        </ProjectionLayout>
      )}
    </main>
  );
}

function ProjectionLayout({
  className,
  children,
  code,
}: {
  className?: string | undefined;
  children: ReactElement | ReactElement[];
  code?: ReactElement | undefined;
}): ReactElement {
  return (
    <div className={styles.layout}>
      <div className={styles.copy}>
        <LanguageToggle />
        {className && <p className={styles.className}>{className}</p>}
        <h1 className={styles.title}>{copyPt.confirmYourAttendance}</h1>
        {children}
        <p className={styles.footnote}>
          {copyPt.justConfirmYourOwnNameTheTeacherReviewsAttendance}
        </p>
      </div>
      {code}
    </div>
  );
}

function ProjectionContent({ token }: { token: string }): ReactElement {
  const visible = useDocumentVisible();
  const query = trpc.studentAttendance.projection.useMutation();
  const lesson = trpc.studentAttendance.inspect.useMutation();
  const read = query.mutate;
  const inspect = lesson.mutate;
  useEffect(() => {
    if (!visible) return;
    const poll = (): void => read({ token });
    poll();
    const timer = globalThis.setInterval(poll, PROJECTION_POLL_MS);
    return () => globalThis.clearInterval(timer);
  }, [read, token, visible]);
  const studentToken = query.data?.token ?? null;
  useEffect(() => {
    if (studentToken) inspect({ token: studentToken });
  }, [inspect, studentToken]);
  const className = lesson.data?.className;
  if (query.error)
    return (
      <ProjectionLayout className={className}>
        <Alert variant="warning" className="max-w-xl text-foreground">
          {query.error.message}
        </Alert>
      </ProjectionLayout>
    );
  if (!studentToken || !query.data?.expiresAt)
    return (
      <ProjectionLayout className={className}>
        <p role="status" className={styles.waiting}>
          {copyPt.waitingTeacherOpenNewQrCode}
        </p>
      </ProjectionLayout>
    );
  const link = `${globalThis.location.origin}/presenca#${studentToken}`;
  return (
    <ProjectionLayout
      className={className}
      code={
        <ProjectionCode url={link} title={copyPt.readWithYourMobilePhoneToConfirmYourAttendance} />
      }
    >
      <p className={styles.instruction}>{copyPt.pointCameraPhoneFindNameConfirm}</p>
      <Countdown until={query.data.expiresAt} />
    </ProjectionLayout>
  );
}

function Countdown({ until }: { until: Date }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = globalThis.setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => globalThis.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((until.getTime() - now) / SECOND_MS));
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = String(seconds % SECONDS_PER_MINUTE).padStart(2, "0");
  return (
    <p className={styles.countdown} role="timer" aria-live="off">
      {copyPt.closesOn} <strong>{`${minutes}:${rest}`}</strong>
    </p>
  );
}
