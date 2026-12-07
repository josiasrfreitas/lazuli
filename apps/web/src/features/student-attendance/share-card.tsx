"use client";
import { useState, type ReactElement } from "react";
import { QrCode } from "lucide-react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { AttendanceSharePanel } from "./share-panel";
import { attendanceTime } from "./location";
import type { AttendanceStatus } from "./staff-section";
import styles from "./teacher-page.module.css";

/**
 * Phone version of the QR sharing: one compact row in the flow of the roster, with the full
 * panel in a dialog the teacher can hold up to the class.
 */
export function AttendanceShareCard({
  sessionId,
  status,
  disabled,
}: {
  sessionId: string;
  status: AttendanceStatus;
  disabled: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const active = status.windows.find((row) => row.active);
  let description = "Os alunos confirmam pelo celular.";
  if (active) description = `Recebendo até ${attendanceTime(active.expiresAt)}`;
  else if (status.restriction) description = status.restriction;
  const count = status.declarations.length;
  return (
    <>
      <div className={styles.card} data-active={Boolean(active)}>
        <span className={styles.cardIcon} aria-hidden="true">
          <QrCode className="size-5" />
        </span>
        <div className={styles.cardText}>
          <span className={styles.cardTitle}>
            Chamada pelo QR Code
            {count > 0 && ` · ${count} ${count === 1 ? "confirmação" : "confirmações"}`}
          </span>
          <span className={styles.cardStatus}>{description}</span>
        </div>
        <Button
          variant={active ? "primary" : "secondary"}
          size="compact-responsive"
          disabled={disabled || (!active && Boolean(status.restriction))}
          onClick={() => setOpen(true)}
        >
          {active ? "Mostrar" : "Abrir"}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPortal>
          <DialogBackdrop />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Chamada pelo QR Code</DialogTitle>
              <DialogDescription>
                Mostre o código para a turma ou copie o link. Quem confirmar entra como presente na
                chamada.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <AttendanceSharePanel
                sessionId={sessionId}
                status={status}
                disabled={disabled}
                embedded
              />
            </DialogBody>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </>
  );
}
