"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { financeLink } from "~/features/students/finance-link";
import copyPt from "../../i18n/pt";
import { PartyPicker, type ContractPartyOption } from "./party-picker";

const NewStudentDialog = dynamic(() =>
  import("~/features/students/new-student/new-student-dialog").then(
    (module) => module.NewStudentDialog,
  ),
);

/** First whose it is; the sheet itself opens on the student's page, and closing it comes back. */
export function NewEnrollment({ onClose }: { onClose: () => void }): ReactElement {
  const router = useRouter();
  const search = useSearchParams().toString();
  const [chosen, setChosen] = useState<ContractPartyOption | null>(null);
  const [registering, setRegistering] = useState(false);
  const open = (studentId: string, novaMatricula: "1" | "cadastro"): void =>
    router.push(
      financeLink(studentId, {
        novaMatricula,
        voltar: search ? `/contratos?${search}` : "/contratos",
      }),
    );
  if (registering)
    return (
      <NewStudentDialog
        onCreated={(id) => open(id, "cadastro")}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        open
      />
    );
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          initialFocus={() =>
            document.querySelector<HTMLInputElement>('input[name="studentSearch"]') ?? true
          }
        >
          <DialogHeader>
            <DialogTitle>{copyPt.ledgerNewEnrollment}</DialogTitle>
            <DialogDescription>{copyPt.whichStudent}</DialogDescription>
          </DialogHeader>
          <DialogBody aria-busy={chosen !== null} className="py-2">
            <PartyPicker
              kind="student"
              onChange={(option) => {
                setChosen(option);
                if (option) open(option.id, "1");
              }}
              onClear={() => setChosen(null)}
              onCreate={() => setRegistering(true)}
              onSearchChange={() => {}}
              value={chosen}
            />
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
