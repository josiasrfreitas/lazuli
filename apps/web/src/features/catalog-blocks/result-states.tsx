"use client";

import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ChartNoAxesColumn, CircleAlert, Lock, RefreshCw, TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";

import motion from "./motion.module.css";
import type { CatalogResult, DeniedClass } from "./spec";

/*
 * The fixed cards of a read that did not return rows, and the operational states of a view. Their
 * wording comes from here and from the typed result, never from a model, so a refusal reads the
 * same wherever it appears. A refusal names only the data class (ADR 0030): never rows, never
 * whether data exists.
 */

const DATA_NAME: Record<DeniedClass, string> = {
  "revenue-totals": "aos totais de faturamento da escola",
  "contracts-receivables": "aos contratos e recebíveis",
  "teacher-performance": "aos indicadores por professor",
  "staff-records": "aos dados de colaboradores",
  expenses: "às despesas",
  administrative: "às análises da escola",
  "pending-validation": "a esta análise, que aguarda validação",
  client: "a esta ação por aqui",
  procedure: "a estes dados",
};

/** What a refusal says happened to the data; the chat adds that nothing reached the assistant. */
const NOTHING_READ = "Nenhum valor foi consultado.";

export function PermissionRefusal({
  dataClass,
  detail = NOTHING_READ,
}: {
  dataClass: DeniedClass;
  detail?: string | undefined;
}): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert role="note" variant="neutral">
        <AlertIcon>
          <Lock aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>Seu perfil não tem acesso {DATA_NAME[dataClass]}</AlertTitle>
          <AlertDescription>
            {detail} Se precisar desse dado, fale com a Administração.
          </AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}

export function InvalidRequest({ message }: { message: string }): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert role="note" variant="warning">
        <AlertIcon>
          <TriangleAlert aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>Não foi possível montar esta consulta</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}

/**
 * A read that failed unexpectedly; the server logged it without the request's data. The retry sits
 * under the text so it never covers it in a narrow card.
 */
export function ReadError({ onRetry }: { onRetry?: (() => void) | undefined }): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert variant="destructive">
        <AlertIcon>
          <CircleAlert aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>Não foi possível carregar estes dados</AlertTitle>
          <AlertDescription>As outras vistas continuam disponíveis.</AlertDescription>
          {onRetry ? (
            <Button className="mt-3" onClick={onRetry} size="sm" variant="secondary">
              <RefreshCw aria-hidden="true" />
              Tentar de novo
            </Button>
          ) : null}
        </AlertContent>
      </Alert>
    </div>
  );
}

/** The card that replaces a block whose result is not `ok`. */
export function ResultRefusal({
  result,
  onRetry,
  deniedDetail,
}: {
  result: Exclude<CatalogResult, { status: "ok" }>;
  onRetry?: (() => void) | undefined;
  deniedDetail?: string | undefined;
}): ReactElement {
  if (result.status === "denied")
    return <PermissionRefusal dataClass={result.dataClass} detail={deniedDetail} />;
  if (result.status === "invalid") return <InvalidRequest message={result.message} />;
  return <ReadError onRetry={onRetry} />;
}

/** A view while its read is pending: the frame of its blocks, with a sweep. */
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
        <div className="grid gap-2">
          <span className={cn("block h-3 w-20 rounded-sm bg-muted", motion.shimmer)} />
          <span className={cn("block h-8 w-24 rounded-sm bg-muted", motion.shimmer)} />
        </div>
      </div>
      <span className={cn("block w-full rounded-md bg-muted", height, motion.shimmer)} />
    </div>
  );
}

/** Nothing for the period; `when` carries its preposition ("no semestre 2026.2", "hoje"). */
export function ViewEmpty({ when }: { when: string }): ReactElement {
  return (
    <div className={cn("grid justify-items-center gap-2 px-4 py-8 text-center", motion.fade)}>
      <ChartNoAxesColumn aria-hidden="true" className="size-5 text-muted-foreground" />
      <p className="text-control font-semibold text-heading">Nada registrado {when}</p>
      <p className="max-w-80 text-caption text-muted-foreground">
        Quando houver registros, a vista aparece aqui. Escolha outro período para comparar.
      </p>
    </div>
  );
}
