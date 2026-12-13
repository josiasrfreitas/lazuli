"use client";
import copyPt from "../../../i18n/pt";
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
      <FormSection title={copyPt.newAttachment}>
        <FormRow>
          <label>
            {copyPt.attachmentName}
            <Input
              name="title"
              placeholder={copyPt.eGExitAuthorization}
              autoComplete="off"
              autoFocus
              required
              maxLength={100}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            {copyPt.descriptionOptional}
            <Input
              name="description"
              placeholder={copyPt.eGPersonsAuthorisedToSeekTheStudent}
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
          {copyPt.cancel}
        </Button>
        <Button type="submit" disabled={!title.trim()}>
          {copyPt.selectFile}
        </Button>
      </div>
    </form>
  );
}
