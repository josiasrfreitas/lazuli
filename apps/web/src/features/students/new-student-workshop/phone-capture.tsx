"use client";

import { Button } from "@lazuli/ui/components/button";
import { ArrowLeft, Check, Copy, RotateCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { Value } from "./fields";
import type { Phone } from "./model";
import motion from "./motion.module.css";
import styles from "./phone-capture.module.css";
import type { DraftController } from "./use-draft";

const LINK = "https://exemplo.com/documentos#oficina-sem-envio";
const QR_SIZE = 152;
const COPIED_MS = 2000;

const STATUS: Record<Phone["status"], string> = {
  generating: "Gerando o QR Code…",
  waiting: "Aguardando o celular",
  received: "Recebido",
  expired: "Este QR Code não vale mais",
};

function CopyLink({ disabled }: { disabled: boolean }): ReactElement {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Button disabled={disabled} onClick={() => setCopied(true)} size="sm" variant="ghost">
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <Value>{copied ? "Link copiado" : "Copiar link"}</Value>
    </Button>
  );
}

/** The code itself: an empty frame while it is made, the squares, or the squares out of use. */
function Code({ phone, onRenew }: { phone: Phone; onRenew: () => void }): ReactElement {
  const { status } = phone;
  return (
    <div className={styles.code} data-status={status}>
      {status === "generating" ? (
        <span aria-hidden="true" className={styles.making} />
      ) : (
        <QRCodeSVG
          className={motion.pop}
          marginSize={3}
          size={QR_SIZE}
          title="QR Code para enviar pelo celular"
          value={LINK}
        />
      )}
      {status === "expired" ? (
        <Button className={motion.enter} onClick={onRenew} size="sm" variant="secondary">
          <RotateCw aria-hidden="true" />
          Gerar outro
        </Button>
      ) : null}
    </div>
  );
}

/** Takes the place of the list inside the column; the list comes back with what arrived. */
export function PhoneCapture({
  controller,
  phone,
  titleOf,
}: {
  controller: DraftController;
  phone: Phone;
  titleOf: (id: string) => string;
}): ReactElement {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  const { status, target, received } = phone;
  const last = received.at(-1);
  const instruction = target
    ? "Aponte a câmera do celular para enviar este anexo."
    : "Aponte a câmera do celular e escolha lá qual documento enviar.";
  return (
    <section aria-label="Enviar pelo celular" className={`${styles.phone} ${motion.enter}`}>
      <header>
        <Button
          aria-label="Voltar aos documentos"
          onClick={controller.closePhone}
          ref={back}
          size="icon-sm"
          variant="ghost"
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <h3 title={target ? titleOf(target) : undefined}>
          {target ? titleOf(target) : "Enviar pelo celular"}
        </h3>
      </header>
      <Code onRenew={() => controller.openPhone(target)} phone={phone} />
      <p aria-live="polite" className={styles.status} data-status={status}>
        {status === "received" ? (
          <Check aria-hidden="true" className={`size-4 ${motion.pop}`} />
        ) : null}
        {status === "waiting" ? <span aria-hidden="true" className={styles.pulse} /> : null}
        <Value>
          {status === "received" && last && !target ? `${titleOf(last)} recebido` : STATUS[status]}
        </Value>
      </p>
      <p className={styles.help}>
        {status === "expired" ? "O que já foi enviado continua nos documentos." : null}
        {status === "received"
          ? target
            ? "Já está na lista de documentos."
            : "Pode enviar outro pelo mesmo código ou voltar à lista."
          : null}
        {status === "generating" || status === "waiting" ? instruction : null}
      </p>
      <footer>
        {status === "expired" ? null : status === "received" ? (
          <Button onClick={controller.closePhone} size="sm" variant="secondary">
            Voltar à lista
          </Button>
        ) : (
          <CopyLink disabled={status !== "waiting"} />
        )}
      </footer>
    </section>
  );
}
