"use client";
import { useEffect, useRef } from "react";
import { parseAsString, useQueryState, useQueryStates } from "nuqs";
import { accountOf, byDate, takesMoney, type LedgerFacts } from "@lazuli/domain/student-ledger";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { useStore, type SheetTarget, type Target } from "./store";

/**
 * `?material=1`, from the home and the list of enrollments: opens the book still owed or, without
 * one, the charge of the book the student needs. `?material=vender` always sells. Answered once, and
 * never over a choice already made.
 */
export function useMaterialLink(): void {
  const { ledger, open, target, picked } = useStore();
  const [requested, setRequested] = useQueryState("material");
  const sells = requested === "vender";
  const asked = requested === "1" || sells;
  const books = trpc.finance.studentBooks.useQuery(
    { studentId: ledger?.studentId ?? "" },
    { enabled: asked && ledger !== undefined },
  );
  const answer = useRef(() => {});
  answer.current = () => {
    void setRequested(null);
    if (!ledger || target.kind !== "home" || picked.length > 0) return;
    const owed = sells
      ? undefined
      : byDate(ledger.charges).find(
          (charge) => charge.kind === "MATERIAL" && takesMoney(accountOf(ledger, charge)),
        );
    if (owed) {
      open({ kind: "charge", id: owed.id });
      return;
    }
    const planned = books.data?.planned.find(({ stageId }) => stageId)?.stageId;
    const stageId = planned ?? books.data?.suggestedStageId;
    open({ kind: "add", book: true, ...(stageId && { stageId }) });
  };
  const settled = asked && ledger !== undefined && !books.isPending;
  useEffect(() => {
    if (settled) answer.current();
  }, [settled]);
}

type Asked = { charge: string | null; enrollment: string | null };
const enrollmentAt = (ledger: LedgerFacts, asked: string | null): string | undefined =>
  ledger.enrollments.find(({ id, contractId }) => id === asked || contractId === asked)?.id;

/** Null when it is gone. The lists only know the contract of an enrollment, so its id serves too. */
function placeOf(ledger: LedgerFacts, { charge, enrollment }: Asked): Target | null {
  if (charge) {
    const found = ledger.charges.find(({ id }) => id === charge);
    return found ? { kind: "charge", id: found.id } : null;
  }
  const id = enrollmentAt(ledger, enrollment);
  return id ? { kind: "enrollment", id } : null;
}

/**
 * `?novaMatricula=`, from the list of enrollments, which closing goes back to. Whoever was just
 * registered (`cadastro`) may already have got an enrollment there; then there is none to add.
 */
function newSheet(ledger: LedgerFacts, asked: string, back: string | null): SheetTarget | null {
  if (asked === "cadastro" && ledger.enrollments.length > 0) return null;
  const sheet: SheetTarget = { mode: "new", enrollmentId: null };
  return back?.startsWith("/") && !back.startsWith("//") ? { ...sheet, back } : sheet;
}

/** The enrollment that waits for a class: the one asked for, or else the one in course or to come. */
function classlessIn(
  { enrollments }: LedgerFacts,
  { asked, today }: { asked: string | null; today: string },
): string | undefined {
  const waits = enrollments.filter(({ endedOn, end }) => !endedOn && end >= today);
  const known = enrollments.find(({ id, contractId }) => id === asked || contractId === asked);
  return (known ?? waits.find(({ classes }) => classes.length === 0) ?? waits.at(-1))?.id;
}

/**
 * `?escolherTurma=1` asks for a class even over what is open, since a deed of the page leads to it.
 * `?cobranca=`, `?matricula=`, `?renovarContrato=` and `?novaMatricula=`, from the lists, the home
 * and the formation: answered once, as if it had been clicked here.
 */
export function usePlaceLink(): void {
  const { ledger, open, openSheet, target, picked, today } = useStore();
  const [asked, setAsked] = useQueryStates({
    cobranca: parseAsString,
    escolherTurma: parseAsString,
    matricula: parseAsString,
    novaMatricula: parseAsString,
    renovarContrato: parseAsString,
  });
  const [back] = useQueryState("voltar");
  const { cobranca: charge, matricula: enrollment, renovarContrato: renewed } = asked;
  const { novaMatricula: added, escolherTurma: classless } = asked;
  const answer = useRef(() => {});
  answer.current = () => {
    void setAsked(null);
    if (ledger && classless) {
      const id = classlessIn(ledger, { asked: enrollment, today });
      if (id) open({ kind: "class", id });
      else openSheet({ mode: "new", enrollmentId: null });
      return;
    }
    if (!ledger || target.kind !== "home" || picked.length > 0) return;
    if (added) {
      const sheet = newSheet(ledger, added, back);
      if (sheet) openSheet(sheet);
      return;
    }
    const enrollmentId = enrollmentAt(ledger, renewed);
    const place = placeOf(ledger, { charge, enrollment });
    if (enrollmentId) openSheet({ mode: "renew", enrollmentId });
    else if (place) open(place);
    else
      toastManager.add({
        title: charge ? copyPt.financeLinkNoCharge : copyPt.financeLinkNoEnrollment,
        type: "info",
      });
  };
  const settled =
    Boolean(charge ?? enrollment ?? renewed ?? added ?? classless) && ledger !== undefined;
  useEffect(() => {
    if (settled) answer.current();
  }, [settled]);
}
