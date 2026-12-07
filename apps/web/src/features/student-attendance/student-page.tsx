"use client";
import type { ReactElement } from "react";
import { Alert, Button, ToastAlert } from "@lazuli/ui";
import { StudentAttendanceFrame } from "./student-frame";
import { DeclarationForm } from "./declaration-form";
import { usePublicLink, type PublicLink } from "./public-link";
import { StudentReceipt } from "./receipt";
import styles from "./student-frame.module.css";
export function StudentAttendancePage(): ReactElement {
  const link = usePublicLink();
  return (
    <StudentAttendanceFrame lesson={link.info}>
      <PublicContent link={link} />
    </StudentAttendanceFrame>
  );
}
function PublicContent({ link }: { link: PublicLink }): ReactElement | null {
  if (link.receipt) return <StudentReceipt receipt={link.receipt} />;
  if (!link.loaded || link.pending)
    return (
      <p role="status" className={styles.status}>
        Abrindo sua aula…
      </p>
    );
  if (!link.token)
    return (
      <Alert>
        Leia o QR Code projetado em sala ou abra o link de presença que o docente compartilhou.
      </Alert>
    );
  if (link.invalid)
    return (
      <ToastAlert variant="destructive">
        Este link está incompleto ou é inválido. Peça ao docente um novo acesso.
      </ToastAlert>
    );
  if (link.error)
    return (
      <div className="grid gap-4">
        <ToastAlert variant="destructive">{link.error.message}</ToastAlert>
        <Button variant="secondary" onClick={link.retry}>
          Tentar novamente
        </Button>
      </div>
    );
  return link.info ? (
    <DeclarationForm key={link.token} token={link.token} info={link.info} />
  ) : null;
}
