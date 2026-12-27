"use client";
import { useEffect, useRef } from "react";
import { useQueryState } from "nuqs";
import { accountOf, byDate, takesMoney } from "@lazuli/domain/student-ledger";
import { trpc } from "~/lib/trpc";
import { useStore } from "./store";

/**
 * `?material=1`, from the home and the list of enrollments: opens the book still owed or, without
 * one, the charge of the book the student needs. Answered once, and never over a choice already made.
 */
export function useMaterialLink(): void {
  const { ledger, open, target, picked } = useStore();
  const [requested, setRequested] = useQueryState("material");
  const asked = requested === "1";
  const books = trpc.finance.studentBooks.useQuery(
    { studentId: ledger?.studentId ?? "" },
    { enabled: asked && ledger !== undefined },
  );
  const answer = useRef(() => {});
  answer.current = () => {
    void setRequested(null);
    if (!ledger || target.kind !== "home" || picked.length > 0) return;
    const owed = byDate(ledger.charges).find(
      (charge) => charge.kind === "MATERIAL" && takesMoney(accountOf(ledger, charge)),
    );
    if (owed) {
      open({ kind: "charge", id: owed.id });
      return;
    }
    const planned = books.data?.planned.find(({ stageId }) => stageId)?.stageId;
    const stageId = planned ?? books.data?.suggestedStageId;
    open({ kind: "add", ...(stageId && { stageId }) });
  };
  const settled = asked && ledger !== undefined && !books.isPending;
  useEffect(() => {
    if (settled) answer.current();
  }, [settled]);
}
