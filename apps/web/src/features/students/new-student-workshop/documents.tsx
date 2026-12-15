"use client";

import { Button } from "@lazuli/ui/components/button";
import { Input } from "@lazuli/ui/components/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@lazuli/ui/components/tooltip";
import { Check, Paperclip, Plus, QrCode, X } from "lucide-react";
import { useState, type ReactElement } from "react";

import styles from "./documents.module.css";
import { Value } from "./fields";
import { DOCUMENT_TITLES } from "./fixtures";
import { requiredDocuments, type DocumentId, type DocumentState, type Draft } from "./model";
import { MoreBelow, useMoreBelow } from "./more-below";
import motion from "./motion.module.css";
import { PhoneCapture } from "./phone-capture";
import type { DraftController } from "./use-draft";

const NAME_LIMIT = 100;

type Row = { id: string; title: string; detail: string; extra: boolean };

function rowsOf(draft: Draft): Row[] {
  return [
    ...requiredDocuments(draft).map((id) => ({ id, ...DOCUMENT_TITLES[id], extra: false })),
    ...draft.extras.map((extra) => ({ ...extra, detail: "Anexo avulso", extra: true })),
  ];
}

function statusText(state: DocumentState, detail: string): string {
  if (state.status === "sending") return "Enviando…";
  return state.status === "sent" ? (state.file ?? "Enviado") : detail;
}

function DocumentRow({ row, controller }: { row: Row; controller: DraftController }): ReactElement {
  const { id, title, detail, extra } = row;
  const state = controller.draft.documents[id] ?? { status: "missing" };
  const sent = state.status === "sent";
  return (
    <li
      className={`${styles.item} ${extra ? motion.enter : ""} ${
        state.status === "sending" ? (motion.sending ?? "") : ""
      }`}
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
      <span className={styles.rowActions}>
        {sent ? null : (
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
        {sent || extra ? (
          <Button
            aria-label={`Remover ${title}`}
            onClick={() => controller.discardDocument(id)}
            size="icon-sm"
            variant="ghost"
          >
            <X aria-hidden="true" />
          </Button>
        ) : null}
      </span>
    </li>
  );
}

function PhoneButton({
  label,
  onClick,
  disabled = false,
  variant = "ghost",
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  variant?: "ghost" | "secondary";
}): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        render={<Button size="icon-sm" variant={variant} />}
      >
        <QrCode aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A name first, then how the file arrives: from this computer or from the phone. */
function NewAttachment({
  controller,
  onDone,
}: {
  controller: DraftController;
  onDone: () => void;
}): ReactElement {
  const [title, setTitle] = useState("");
  const name = title.trim();
  const add = (arrive: (id: string) => void): void => {
    if (!name) return;
    arrive(controller.addExtra(name));
    onDone();
  };
  return (
    <div
      className={`${styles.adding} ${motion.enter}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onDone();
      }}
    >
      <Input
        aria-label="Nome do anexo"
        autoComplete="off"
        autoFocus
        maxLength={NAME_LIMIT}
        name="document.extra"
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          add(controller.send);
        }}
        placeholder="Nome, ex.: Histórico escolar"
        size="sm"
        value={title}
      />
      <div>
        <Button disabled={!name} onClick={() => add(controller.send)} size="sm" variant="secondary">
          Escolher arquivo
        </Button>
        <PhoneButton
          disabled={!name}
          label="Enviar este anexo pelo celular"
          onClick={() => add(controller.openPhone)}
          variant="secondary"
        />
        <Button onClick={onDone} size="sm" variant="ghost">
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/** Every document of the enrollment with its state. Only the list scrolls when it gets long. */
export function Documents({ controller }: { controller: DraftController }): ReactElement {
  const [adding, setAdding] = useState(false);
  const { draft, phone } = controller;
  const rows = rowsOf(draft);
  const more = useMoreBelow(rows.length);
  const sent = rows.filter(({ id }) => draft.documents[id]?.status === "sent").length;
  if (phone)
    return (
      <PhoneCapture
        controller={controller}
        phone={phone}
        titleOf={(id) =>
          rows.find((row) => row.id === id)?.title ?? DOCUMENT_TITLES[id as DocumentId].title
        }
      />
    );
  return (
    <section aria-label="Documentos" className={styles.documents}>
      <header className={styles.head}>
        <h3>Documentos</h3>
        <span>
          <Value>{`${sent} de ${rows.length} enviados`}</Value>
        </span>
        <PhoneButton label="Enviar pelo celular" onClick={() => controller.openPhone(null)} />
      </header>
      <div className={styles.scroll}>
        <ul className={`${styles.items} scrollbar-subtle`} ref={more.ref}>
          {rows.map((row) => (
            <DocumentRow controller={controller} key={row.id} row={row} />
          ))}
        </ul>
        <MoreBelow more={more} noun={["documento", "documentos"]} />
      </div>
      {adding ? (
        <NewAttachment controller={controller} onDone={() => setAdding(false)} />
      ) : (
        <Button className={styles.add} onClick={() => setAdding(true)} size="sm" variant="ghost">
          <Plus aria-hidden="true" />
          Adicionar outro anexo
        </Button>
      )}
    </section>
  );
}
