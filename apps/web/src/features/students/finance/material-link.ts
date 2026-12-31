"use client";
import { useEffect, useRef } from "react";
import { parseAsString, useQueryState, useQueryStates } from "nuqs";
import type { RouterOutputs } from "@lazuli/api";
import {
  accountOf,
  byDate,
  takesMoney,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { renewalOf } from "./sheet-start";
import { useStore, type SheetTarget, type Target } from "./store";

type Books = RouterOutputs["finance"]["studentBooks"];
/** The lists may only know the contract of an enrollment, so its id serves too. */
const enrollmentAt = (ledger: LedgerFacts, asked: string | null): string | undefined =>
  ledger.enrollments.find(({ id, contractId }) => id === asked || contractId === asked)?.id;

/** The one already owed, of this enrollment before any other. */
function owedBook(ledger: LedgerFacts, enrollmentId: string | undefined): Charge | undefined {
  const waiting = byDate(ledger.charges).filter(
    (charge) => charge.kind === "MATERIAL" && takesMoney(accountOf(ledger, charge)),
  );
  return waiting.find((charge) => charge.enrollmentId === enrollmentId) ?? waiting[0];
}
function nextStage(books: Books | undefined, contractId: string | null | undefined): string | null {
  const planned = (books?.planned ?? []).filter(({ stageId }) => stageId);
  const next = planned.find((book) => book.contractId === contractId) ?? planned[0];
  return next?.stageId ?? books?.suggestedStageId ?? null;
}
type Sale = { enrollmentId: string | undefined; named: string | null; books: Books | undefined };
/** The charge of a book: the one named, the one agreed or the one the school suggests. */
function saleOf(ledger: LedgerFacts, { enrollmentId, named, books }: Sale): Target {
  const contractId = ledger.enrollments.find(({ id }) => id === enrollmentId)?.contractId;
  const stageId = named ?? nextStage(books, contractId);
  return {
    kind: "add",
    book: true,
    ...(stageId && { stageId }),
    ...(enrollmentId && { enrollmentId }),
  };
}

/**
 * `?material=1`, from the home and the list of enrollments: opens the book still owed or, without
 * one, the charge of the book the student needs. `?material=vender` always sells. With `matricula`,
 * the one it came from is looked at first and goes already chosen, and `livro` is the book it named.
 * Answered once, and never over a
 * choice already made.
 */
export function useMaterialLink(): void {
  const { ledger, open, target, picked } = useStore();
  const [{ material: requested, matricula: from, livro: named }, setAsked] = useQueryStates({
    livro: parseAsString,
    material: parseAsString,
    matricula: parseAsString,
  });
  const sells = requested === "vender";
  const asked = requested === "1" || sells;
  const books = trpc.finance.studentBooks.useQuery(
    { studentId: ledger?.studentId ?? "" },
    { enabled: asked && ledger !== undefined },
  );
  const answer = useRef(() => {});
  answer.current = () => {
    void setAsked(null);
    // The contract of an enrollment sells its book from here too, with that enrollment open.
    const free =
      target.kind === "home" || target.kind === "closed" || (sells && target.kind === "enrollment");
    if (!ledger || !free || picked.length > 0) return;
    const enrollmentId = enrollmentAt(ledger, from);
    const owed = sells ? undefined : owedBook(ledger, enrollmentId);
    open(
      owed
        ? { kind: "charge", id: owed.id }
        : saleOf(ledger, { enrollmentId, named, books: books.data }),
    );
  };
  const settled = asked && ledger !== undefined && !books.isPending;
  useEffect(() => {
    if (settled) answer.current();
  }, [settled]);
}

type Asked = { charge: string | null; enrollment: string | null };

/** Null when it is gone. */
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
function newSheet(
  ledger: LedgerFacts,
  { asked, back }: { asked: string; back: string | null },
): SheetTarget | null {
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

const sayGone = ({ charge }: Asked): void => {
  toastManager.add({
    title: charge ? copyPt.financeLinkNoCharge : copyPt.financeLinkNoEnrollment,
    type: "info",
  });
};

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
  // There the enrollment only says where the book goes.
  const [material] = useQueryState("material");
  const { cobranca: charge, matricula: enrollment, renovarContrato: renewed } = asked;
  const { novaMatricula: added, escolherTurma: classless } = asked;
  const askClass = (id: string | undefined): void => {
    if (id) open({ kind: "class", id });
    else openSheet({ mode: "new", enrollmentId: null });
  };
  const answer = useRef(() => {});
  answer.current = () => {
    void setAsked(null);
    if (ledger && classless) {
      askClass(classlessIn(ledger, { asked: enrollment, today }));
      return;
    }
    if (!ledger || target.kind !== "home" || picked.length > 0) return;
    if (added) {
      const sheet = newSheet(ledger, { asked: added, back });
      if (sheet) openSheet(sheet);
      return;
    }
    const enrollmentId = enrollmentAt(ledger, renewed);
    const place = placeOf(ledger, { charge, enrollment });
    if (enrollmentId) openSheet(renewalOf(ledger, enrollmentId));
    else if (place) open(place);
    else sayGone({ charge, enrollment });
  };
  const settled =
    Boolean(charge ?? enrollment ?? renewed ?? added ?? classless) &&
    material === null &&
    ledger !== undefined;
  useEffect(() => {
    if (settled) answer.current();
  }, [settled]);
}
