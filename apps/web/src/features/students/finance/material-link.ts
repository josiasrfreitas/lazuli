"use client";
import { useEffect, useRef } from "react";
import { parseAsString, useQueryState, useQueryStates } from "nuqs";
import { accountOf, byDate, takesMoney, type LedgerFacts } from "@lazuli/domain/student-ledger";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { useStore, type Target } from "./store";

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

type Asked = { charge: string | null; enrollment: string | null };

/** Null when it is gone. The lists only know the contract of an enrollment, so its id serves too. */
function placeOf(ledger: LedgerFacts, { charge, enrollment }: Asked): Target | null {
  if (charge) {
    const found = ledger.charges.find(({ id }) => id === charge);
    return found ? { kind: "charge", id: found.id } : null;
  }
  const found = ledger.enrollments.find(
    ({ id, contractId }) => id === enrollment || contractId === enrollment,
  );
  return found ? { kind: "enrollment", id: found.id } : null;
}

/** `?cobranca=` and `?matricula=`, from the lists: answered once, as if it had been clicked here. */
export function usePlaceLink(): void {
  const { ledger, open, target, picked } = useStore();
  const [{ cobranca: charge, matricula: enrollment }, setAsked] = useQueryStates({
    cobranca: parseAsString,
    matricula: parseAsString,
  });
  const answer = useRef(() => {});
  answer.current = () => {
    void setAsked(null);
    if (!ledger || target.kind !== "home" || picked.length > 0) return;
    const place = placeOf(ledger, { charge, enrollment });
    if (place) open(place);
    else
      toastManager.add({
        title: charge ? copyPt.financeLinkNoCharge : copyPt.financeLinkNoEnrollment,
        type: "info",
      });
  };
  const settled = Boolean(charge ?? enrollment) && ledger !== undefined;
  useEffect(() => {
    if (settled) answer.current();
  }, [settled]);
}
