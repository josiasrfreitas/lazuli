"use client";

import { Button } from "@lazuli/ui/components/button";
import { toastManager } from "@lazuli/ui/components/toast";
import { Check, FileSpreadsheet, LoaderCircle } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";

import motion from "../motion.module.css";

/*
 * "Baixar planilha" on a rendered block or view: the chart on the first sheet, the data on the
 * second. In the prototype it only walks through its states; no file is produced.
 */

type Phase = "idle" | "preparing" | "ready";

const PREPARE_MS = 900;
const READY_MS = 1800;

const LABEL: Record<Phase, string> = {
  idle: "Baixar planilha",
  preparing: "Preparando…",
  ready: "Planilha pronta",
};

function PhaseIcon({ phase }: { phase: Phase }): ReactElement {
  if (phase === "preparing")
    return (
      <LoaderCircle
        aria-hidden="true"
        className="animate-spin motion-reduce:animate-none"
        key={phase}
      />
    );
  if (phase === "ready") return <Check aria-hidden="true" className={motion.swap} key={phase} />;
  return <FileSpreadsheet aria-hidden="true" className={motion.swap} key={phase} />;
}

export function SpreadsheetAction({
  title,
  compact = false,
}: {
  title: string;
  compact?: boolean;
}): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  useEffect(() => {
    if (phase === "idle") return;
    const timeout = globalThis.setTimeout(
      () => {
        if (phase === "preparing") {
          toastManager.add({
            title: `Planilha de “${title}” pronta`,
            description:
              "Gráfico na primeira aba, dados na segunda. Protótipo: nenhum arquivo foi gerado.",
            type: "success",
          });
        }
        setPhase(phase === "preparing" ? "ready" : "idle");
      },
      phase === "preparing" ? PREPARE_MS : READY_MS,
    );
    return () => globalThis.clearTimeout(timeout);
  }, [phase, title]);
  return (
    <Button
      aria-label={compact ? `${LABEL[phase]}: ${title}` : undefined}
      disabled={phase === "preparing"}
      onClick={() => setPhase("preparing")}
      size={compact ? "icon-sm" : "sm"}
      variant="ghost"
    >
      <PhaseIcon phase={phase} />
      {compact ? null : <span aria-live="polite">{LABEL[phase]}</span>}
    </Button>
  );
}
