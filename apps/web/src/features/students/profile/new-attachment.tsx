"use client";
import { useState, type ReactElement } from "react";
import { Button, FormRow, FormSection, Input } from "@lazuli/ui";
import type { DocumentDefinition } from "~/features/student-documents/model";

export function NewAttachment({
  onCancel,
  onContinue,
}: {
  onCancel: () => void;
  onContinue: (document: DocumentDefinition) => void;
}): ReactElement {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  return (
    <form
      noValidate
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim())
          onContinue({
            id: `custom_${crypto.randomUUID()}`,
            title: title.trim(),
            detail: description.trim(),
            extracts: false,
          });
      }}
    >
      <FormSection title="Novo anexo">
        <FormRow>
          <label>
            Nome do anexo
            <Input
              name="title"
              placeholder="Ex.: Autorização de saída"
              autoComplete="off"
              autoFocus
              required
              maxLength={100}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Descrição (opcional)
            <Input
              name="description"
              placeholder="Ex.: Pessoas autorizadas a buscar o aluno"
              autoComplete="off"
              maxLength={240}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </FormRow>
      </FormSection>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!title.trim()}>
          Selecionar arquivo
        </Button>
      </div>
    </form>
  );
}
