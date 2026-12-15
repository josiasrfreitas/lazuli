"use client";

import { Button } from "@lazuli/ui/components/button";
import { CheckCircle2, CircleAlert, Clock3 } from "lucide-react";
import type { ReactElement } from "react";

import { DOCUMENT_TITLES } from "./fixtures";
import { issuesOf, missingDocuments, pendingLater, type Draft } from "./model";
import motion from "./motion.module.css";
import styles from "./review.module.css";
import type { DraftController } from "./use-draft";

/** What stops the enrollment now, in words: the first field problem of each kind and the placement. */
export function blockersOf(draft: Draft): string[] {
  const messages = [...new Set(issuesOf(draft).map((issue) => issue.message))];
  return draft.placement
    ? ["Conclua o nivelamento do lead antes de criar o aluno.", ...messages]
    : messages;
}

function Blockers({ messages }: { messages: string[] }): ReactElement | null {
  if (messages.length === 0) return null;
  return (
    <div className={`${styles.group} ${motion.enter}`} data-tone="blocking">
      <h3>
        <CircleAlert aria-hidden="true" className="size-4" />
        Falta para concluir
      </h3>
      <ul>
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * What is missing. Blocking problems come first; documents are listed and sent from here only when
 * the screen has no other place for them.
 */
export function PendingReview({
  controller,
  documentsHere,
}: {
  controller: DraftController;
  documentsHere: boolean;
}): ReactElement {
  const { draft } = controller;
  const blockers = blockersOf(draft);
  const later = pendingLater(draft);
  const missing = missingDocuments(draft);
  const documents = documentsHere ? missing : [];
  const clear = blockers.length + later.length + documents.length === 0;
  return (
    <div className={styles.pending}>
      <Blockers messages={blockers} />
      {clear ? (
        <div className={`${styles.group} ${motion.enter}`} data-tone="clear">
          <h3>
            <CheckCircle2 aria-hidden="true" className="size-4" />
            Pronto para concluir
          </h3>
          {missing.length > 0 ? (
            <p>
              {missing.length === 1
                ? "Falta 1 documento, que pode ser enviado depois."
                : `Faltam ${missing.length} documentos, que podem ser enviados depois.`}
            </p>
          ) : null}
        </div>
      ) : null}
      {later.length + documents.length > 0 ? (
        <div className={styles.group}>
          <h3>
            <Clock3 aria-hidden="true" className="size-4" />
            Pode ficar para depois
          </h3>
          <ul>
            {later.map((item) => (
              <li key={item.id}>
                {item.label}
                <small>{item.detail}</small>
              </li>
            ))}
            {documents.map((id) => (
              <li className={styles.document} key={id}>
                {DOCUMENT_TITLES[id].title}
                <Button
                  aria-label={`Enviar ${DOCUMENT_TITLES[id].title}`}
                  loading={draft.documents[id]?.status === "sending"}
                  onClick={() => controller.send(id)}
                  size="sm"
                  variant="secondary"
                >
                  Enviar
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
