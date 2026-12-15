"use client";
import type { ReactElement } from "react";
import { Button, DialogClose, Field, Input, Label, Textarea } from "@lazuli/ui";
import cards from "~/features/analytics/cards.module.css";
import { EvolutionBody } from "./pedagogy-charts";
import { shortDate, type Pedagogy } from "./pedagogy-model";
import { RecordDialog } from "./record-dialog";

export type PedagogyDialog = "attendance" | "grades" | "occurrence" | "intervention" | null;
const TITLES: Record<NonNullable<PedagogyDialog>, [string, string]> = {
  attendance: ["Histórico de presença", "Todas as chamadas do estágio"],
  grades: ["Avaliações do estágio", "Notas por competência e unidade"],
  occurrence: ["Registrar ocorrência", "Fica no acompanhamento do aluno"],
  intervention: ["Registrar intervenção", "Responde a uma ocorrência aberta"],
};
const STATE = { present: "Presente", absent: "Faltou", compensated: "Compensada" } as const;

/** Stand-ins: the real dialogs stay as they are; here they only prove access and focus return. */
export function PedagogyDialogs({
  dialog,
  data,
  onClose,
}: {
  dialog: PedagogyDialog;
  data: Pedagogy;
  onClose: () => void;
}): ReactElement {
  const [title, description] = dialog ? TITLES[dialog] : ["", ""];
  const form = dialog === "occurrence" || dialog === "intervention";
  return (
    <RecordDialog
      open={dialog !== null}
      title={title}
      description={description}
      onClose={onClose}
      footer={
        form && (
          <>
            <DialogClose render={<Button variant="ghost" />}>Cancelar</DialogClose>
            <Button onClick={onClose}>Registrar</Button>
          </>
        )
      }
    >
      {dialog === "attendance" && (
        <table className={cards.table}>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Situação</th>
            </tr>
          </thead>
          <tbody>
            {data.lessons.toReversed().map((lesson) => (
              <tr key={lesson.date}>
                <th scope="row">{shortDate(lesson.date)}</th>
                <td>{STATE[lesson.state]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {dialog === "grades" && <EvolutionBody data={data} />}
      {form && (
        <>
          <Field>
            <Label>Título</Label>
            <Input autoComplete="off" />
          </Field>
          <Field>
            <Label>{dialog === "occurrence" ? "Relato" : "O que foi feito"}</Label>
            <Textarea rows={3} />
          </Field>
        </>
      )}
    </RecordDialog>
  );
}
