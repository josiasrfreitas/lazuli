"use client";

import { Button } from "@lazuli/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";
import { Check, Paperclip, Smartphone, X } from "lucide-react";
import type { ReactElement } from "react";

import styles from "./documents.module.css";
import { Value } from "./fields";
import { DOCUMENT_TITLES } from "./fixtures";
import { missingDocuments, requiredDocuments, type DocumentId, type DocumentState } from "./model";
import motion from "./motion.module.css";
import type { DraftController } from "./use-draft";

type DocumentsProps = {
  controller: DraftController;
  /** `panel`: tall rows; `rail`: compact rows; `strip`: side by side. */
  layout: "panel" | "rail" | "strip";
};

function statusText(state: DocumentState, detail: string): string {
  if (state.status === "sending") return "Enviando…";
  return state.status === "sent" ? (state.file ?? "Enviado") : detail;
}

function DocumentRow({
  id,
  controller,
}: {
  id: DocumentId;
  controller: DraftController;
}): ReactElement {
  const state = controller.draft.documents[id];
  const { title, detail } = DOCUMENT_TITLES[id];
  const sent = state.status === "sent";
  return (
    <li
      className={`${styles.item} ${state.status === "sending" ? (motion.sending ?? "") : ""}`}
      data-status={state.status}
    >
      <span className={styles.icon}>
        {sent ? (
          <Check aria-hidden="true" className={`size-4 ${motion.pop}`} />
        ) : (
          <Paperclip aria-hidden="true" className="size-4" />
        )}
      </span>
      <span className={styles.copy}>
        <strong title={title}>{title}</strong>
        <small aria-live="polite">
          <Value>{statusText(state, detail)}</Value>
        </small>
      </span>
      {sent ? (
        <Button
          aria-label={`Remover ${title}`}
          onClick={() => controller.discardDocument(id)}
          size="icon-sm"
          variant="ghost"
        >
          <X aria-hidden="true" />
        </Button>
      ) : (
        <Button
          aria-label={`Enviar ${title}`}
          disabled={state.status === "sending"}
          onClick={() => controller.send(id)}
          size="sm"
          variant="secondary"
        >
          Enviar
        </Button>
      )}
    </li>
  );
}

function PhoneCapture(): ReactElement {
  return (
    <Popover>
      <PopoverTrigger
        render={<Button aria-label="Enviar pelo celular" size="icon-sm" variant="ghost" />}
      >
        <Smartphone aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" size="md">
        <PopoverTitle>Enviar pelo celular</PopoverTitle>
        <p className="mt-2 text-muted-foreground">
          Aqui fica o QR code que já existe hoje: a foto tirada no celular aparece nesta lista.
        </p>
      </PopoverContent>
    </Popover>
  );
}

/** Every document the enrollment asks for, with its state: how many arrived and which are missing. */
export function Documents({ controller, layout }: DocumentsProps): ReactElement {
  const required = requiredDocuments(controller.draft);
  const sent = required.length - missingDocuments(controller.draft).length;
  return (
    <section aria-label="Documentos" className={styles.documents} data-layout={layout}>
      <header className={styles.head}>
        <h3>Documentos</h3>
        <span>
          <Value>{`${sent} de ${required.length} enviados`}</Value>
        </span>
        <PhoneCapture />
      </header>
      <ul className={styles.items}>
        {required.map((id) => (
          <DocumentRow controller={controller} id={id} key={id} />
        ))}
      </ul>
    </section>
  );
}
