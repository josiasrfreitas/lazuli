"use client";

import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ChartNoAxesColumn, CircleSlash, Lock, RefreshCw, TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";

import motion from "../motion.module.css";
import type { CatalogResult, DeniedClass } from "./spec";

/*
 * The fixed cards of a read that did not return rows, and the operational states of a fixed view.
 * Their wording comes from here and from the typed result, never from the model, so a refusal reads
 * the same whatever the model says around it.
 */

const DATA_NAME: Record<DeniedClass, string> = {
  "revenue-totals": "aos totais de faturamento da escola",
  "teacher-performance": "aos indicadores por professor",
  "staff-records": "aos dados de colaboradores",
  expenses: "às despesas",
};

export function PermissionRefusal({ dataName }: { dataName: string }): ReactElement {
  return (
    <Alert role="note" variant="neutral">
      <AlertIcon>
        <Lock aria-hidden="true" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>Seu perfil não tem acesso {dataName}</AlertTitle>
        <AlertDescription>
          Nenhum valor foi consultado nem enviado ao assistente. Se precisar desse dado, fale com a
          Administração.
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}

export function InvalidRequest({ message }: { message: string }): ReactElement {
  return (
    <Alert role="note" variant="warning">
      <AlertIcon>
        <TriangleAlert aria-hidden="true" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>Não consegui montar essa consulta</AlertTitle>
        <AlertDescription>{message} Reformule a pergunta com outro período.</AlertDescription>
      </AlertContent>
    </Alert>
  );
}

export function ResultRefusal({
  result,
}: {
  result: Exclude<CatalogResult, { status: "ok" }>;
}): ReactElement {
  return result.status === "denied" ? (
    <PermissionRefusal dataName={DATA_NAME[result.dataClass]} />
  ) : (
    <InvalidRequest message={result.message} />
  );
}

/** No read of the catalog answers the question: say so, and offer what exists nearby. */
export function NoMetric({
  nearby,
  onAsk,
}: {
  nearby: readonly string[];
  onAsk?: (question: string) => void;
}): ReactElement {
  return (
    <div className="grid gap-3 rounded-lg bg-muted p-4">
      <div className="flex items-start gap-3">
        <CircleSlash aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="grid gap-1">
          <p className="text-control font-semibold text-heading">
            Nenhuma métrica do Lazuli responde a isso
          </p>
          <p className="text-caption text-muted-foreground">
            Ainda não há análise de despesas. Não vou estimar um número que o sistema não calcula.
          </p>
        </div>
      </div>
      <div className="grid gap-2 pl-7">
        <p className="text-caption text-muted-foreground">O que existe perto disso:</p>
        <ul className={cn("flex flex-wrap gap-2", motion.stagger)}>
          {nearby.map((question) => (
            <li key={question}>
              <Button
                className="h-auto py-1.5 text-left whitespace-normal"
                onClick={() => onAsk?.(question)}
                size="sm"
                variant="secondary"
              >
                {question}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** A fixed view while its read is pending: the frame of its blocks, with a sweep. */
export function ViewLoading({
  chartHeight = "md",
}: {
  chartHeight?: "sm" | "md" | "lg" | undefined;
}): ReactElement {
  const height = { sm: "h-36", md: "h-52", lg: "h-72" }[chartHeight];
  return (
    <div
      aria-busy="true"
      aria-label="Carregando"
      className={cn("grid gap-4", motion.fade)}
      role="status"
    >
      <div className="flex gap-8">
        <div className="grid gap-2">
          <span className={cn("block h-3 w-24 rounded-sm bg-muted", motion.shimmer)} />
          <span className={cn("block h-8 w-32 rounded-sm bg-muted", motion.shimmer)} />
        </div>
      </div>
      <span className={cn("block w-full rounded-md bg-muted", height, motion.shimmer)} />
    </div>
  );
}

export function ViewEmpty({ period }: { period: string }): ReactElement {
  return (
    <div className={cn("grid justify-items-center gap-2 px-4 py-8 text-center", motion.fade)}>
      <ChartNoAxesColumn aria-hidden="true" className="size-5 text-muted-foreground" />
      <p className="text-control font-semibold text-heading">
        Nada registrado em {period.toLowerCase()}
      </p>
      <p className="max-w-80 text-caption text-muted-foreground">
        Quando houver registros no período, a vista aparece aqui. Escolha outro período para
        comparar.
      </p>
    </div>
  );
}

export function ViewError({ onRetry }: { onRetry: () => void }): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert variant="destructive">
        <AlertContent>
          <AlertTitle>Não foi possível carregar esta vista</AlertTitle>
          <AlertDescription>As outras vistas continuam disponíveis.</AlertDescription>
        </AlertContent>
        <AlertAction>
          <Button onClick={onRetry} size="sm" variant="secondary">
            <RefreshCw aria-hidden="true" />
            Tentar de novo
          </Button>
        </AlertAction>
      </Alert>
    </div>
  );
}
