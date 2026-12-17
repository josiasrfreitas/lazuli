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

import { labCopy } from "~/features/chat-lab/copy";
import { trpc } from "~/lib/trpc";

import { elementsCopy } from "./copy";
import motion from "./motion.module.css";

const COST_DIGITS = 5;
const costFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});
const tokenFormatter = new Intl.NumberFormat("pt-BR");

/** Tokens and estimated cost per person over every recorded question, read from the ledger. */
export function ChatUsageTotals(): ReactElement {
  const totals = trpc.chat.usageByPerson.useQuery();
  if (totals.isError) return <p className="text-caption text-destructive">{labCopy.usageFailed}</p>;
  if (!totals.data) return <p className="text-caption text-muted-foreground">…</p>;
  if (totals.data.length === 0)
    return <p className="text-caption text-muted-foreground">{elementsCopy.totalsEmpty}</p>;
  return (
    <div className={motion.enter}>
      <TableContainer>
        <Table aria-label={elementsCopy.totalsTitle} density="dense">
          <TableHeader>
            <TableRow>
              <TableHead>{labCopy.person}</TableHead>
              <TableHead numeric>{labCopy.questions}</TableHead>
              <TableHead numeric>{labCopy.inputTokens}</TableHead>
              <TableHead numeric>{labCopy.outputTokens}</TableHead>
              <TableHead numeric>{labCopy.estimatedCost}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {totals.data.map((row) => (
              <TableRow key={row.staffUserId}>
                <TableCell>{row.staffName}</TableCell>
                <TableCell numeric>{row.questions}</TableCell>
                <TableCell numeric>{tokenFormatter.format(row.inputTokens)}</TableCell>
                <TableCell numeric>{tokenFormatter.format(row.outputTokens)}</TableCell>
                <TableCell numeric>{costFormatter.format(row.estimatedCostUsd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
