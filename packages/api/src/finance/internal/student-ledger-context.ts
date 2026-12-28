import { saoPauloDateOnly, type ReceiptChoice, type SettlementHistory } from "@lazuli/domain";
import type {
  LedgerCharge,
  LedgerClosing,
  LedgerEnrollment,
  LedgerSheet,
  SaveStudentLedgerInput,
} from "@lazuli/validators";
import type { ClosedEnrollment } from "./student-ledger-closing.js";
import type { WrittenSheet } from "./student-ledger-sheet-record.js";
import type { Target } from "./student-ledger-funding.js";
import type { SoldBook } from "./student-ledger-books.js";
import type { PlannedTerms } from "./material-schedule.js";
import type { FinanceDatabase } from "./shared.js";

export type LedgerActor = { id: string; name: string };
/** What every step of one save shares. */
export type LedgerContext = {
  database: FinanceDatabase;
  studentId: string;
  actor: LedgerActor;
  now: Date;
  today: string;
  /** The sentence of the change; it is also the reason of whatever asks for one. */
  text: string;
  payerId: string | undefined;
  /** New money is all of one payer; undoing may touch what several payments did. */
  onePayer: boolean;
  /** Going back to what there already was, so what was agreed then is agreed again. */
  reverting: boolean;
  refunds: NonNullable<SaveStudentLedgerInput["refunds"]>;
  undoneRefunds: string[];
  payments: NonNullable<SaveStudentLedgerInput["payments"]>;
  commandId: string;
  /** The enrollment that this save ends. */
  closing: LedgerClosing | undefined;
  /** The new enrollment that this save writes whole. */
  sheet: LedgerSheet | undefined;
  /** Filled along the way: what `sheet` did around the charges. */
  written: WrittenSheet | null;
  /** What each change being undone did around the charges, newest first. */
  undoing: { closed: ClosedEnrollment | null; sheet: WrittenSheet | null }[];
  /** Filled along the way: what `closing` did. */
  closed: ClosedEnrollment | null;
  books: NonNullable<SaveStudentLedgerInput["books"]>;
  sales: NonNullable<SaveStudentLedgerInput["sales"]>;
  /** Filled along the way: how each installment of a catalog book is expected to come in. */
  planned: Map<string, PlannedTerms>;
  /** Filled along the way: what `books` sold. */
  sold: SoldBook[];
  /** Filled along the way: the order a new charge goes into, by charge or by what they share. */
  orders: Map<string, string>;
  /** Why each risk was marked or closed; null when a change is undone or redone. */
  risks: NonNullable<SaveStudentLedgerInput["risks"]> | null;
};
/** One charge that has to end as `wanted`; null is without the charge. */
export type ChargePlan = {
  id: string;
  studentId: string;
  now: LedgerCharge | null;
  wanted: LedgerCharge | null;
  /** What its price comes from; absent for a new charge. */
  timeline: SettlementHistory | undefined;
  /** The enrollment as it was previewed. */
  enrollment: LedgerEnrollment | undefined;
  sent: Target[];
  targets: Target[];
  /** Receipts to enter with a decision already made, instead of one found from what was sent. */
  posted?: {
    receipt: LedgerCharge["receipts"][number];
    own: number;
    choice: ReceiptChoice;
    /** Gives up whatever the receipt leaves owed. */
    writtenOff: boolean;
    targets: Target[];
  }[];
};

type Asked = Partial<
  Pick<SaveStudentLedgerInput, "refunds" | "undoneRefunds" | "payments" | "books" | "sales">
>;
const askedOf = (
  input: Asked,
): Pick<LedgerContext, "refunds" | "undoneRefunds" | "payments" | "books" | "sales"> => ({
  refunds: input.refunds ?? [],
  undoneRefunds: input.undoneRefunds ?? [],
  payments: input.payments ?? [],
  books: input.books ?? [],
  sales: input.sales ?? [],
});

const MIN_REASON = 3;
export function ledgerContext(
  database: FinanceDatabase,
  input: Pick<LedgerContext, "studentId" | "actor" | "now" | "text" | "commandId"> &
    Asked &
    Partial<
      Pick<SaveStudentLedgerInput, "payerId"> &
        Pick<LedgerContext, "closing" | "sheet" | "undoing" | "onePayer" | "reverting">
    > & { risks?: LedgerContext["risks"] | undefined },
): LedgerContext {
  return {
    database,
    studentId: input.studentId,
    actor: input.actor,
    now: input.now,
    today: saoPauloDateOnly(input.now),
    text: input.text.length < MIN_REASON ? "Alteração no financeiro do aluno" : input.text,
    payerId: input.payerId,
    onePayer: input.onePayer ?? false,
    reverting: input.reverting ?? false,
    ...askedOf(input),
    commandId: input.commandId,
    closing: input.closing,
    sheet: input.sheet,
    written: null,
    undoing: input.undoing ?? [],
    closed: null,
    planned: new Map(),
    sold: [],
    orders: new Map(),
    risks: input.risks === null ? null : (input.risks ?? []),
  };
}
