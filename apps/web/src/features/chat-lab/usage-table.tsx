"use client";

import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import type { ReactElement } from "react";

import { formatDateOnlyBR } from "~/lib/format";
import motion from "~/features/chat-elements/motion.module.css";
import { trpc } from "~/lib/trpc";

import { labCopy } from "./copy";

const COST_DIGITS = 5;
const costFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});
const tokenFormatter = new Intl.NumberFormat("pt-BR");

/** Usage and estimated cost per person and São Paulo day, read from the ledger. */
export function ChatUsageTable(): ReactElement {
  const usage = trpc.chat.usageByPersonDay.useQuery({ days: 30 });
  if (usage.isError) return <p className="text-caption text-destructive">{labCopy.usageFailed}</p>;
  if (!usage.data) return <p className="text-caption text-muted-foreground">…</p>;
  if (usage.data.length === 0)
    return <p className="text-caption text-muted-foreground">{labCopy.usageEmpty}</p>;
  return (
    <div className={motion.enter}>
      <TableContainer>
        <Table aria-label={labCopy.usageTitle} density="dense">
          <TableHeader>
            <TableRow>
              <TableHead>{labCopy.day}</TableHead>
              <TableHead>{labCopy.person}</TableHead>
              <TableHead numeric>{labCopy.questions}</TableHead>
              <TableHead numeric>{labCopy.modelRequests}</TableHead>
              <TableHead numeric>{labCopy.inputTokens}</TableHead>
              <TableHead numeric>{labCopy.cachedTokens}</TableHead>
              <TableHead numeric>{labCopy.outputTokens}</TableHead>
              <TableHead numeric>{labCopy.reasoningTokens}</TableHead>
              <TableHead numeric>{labCopy.estimatedCost}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {usage.data.map((row) => (
              <TableRow key={`${row.day}|${row.staffUserId}`}>
                <TableCell>{formatDateOnlyBR(row.day)}</TableCell>
                <TableCell>{row.staffName}</TableCell>
                <TableCell numeric>{row.questions}</TableCell>
                <TableCell numeric>{row.modelRequests}</TableCell>
                <TableCell numeric>{tokenFormatter.format(row.inputTokens)}</TableCell>
                <TableCell numeric>{tokenFormatter.format(row.cachedInputTokens)}</TableCell>
                <TableCell numeric>{tokenFormatter.format(row.outputTokens)}</TableCell>
                <TableCell numeric>{tokenFormatter.format(row.reasoningTokens)}</TableCell>
                <TableCell numeric>{costFormatter.format(row.estimatedCostUsd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
