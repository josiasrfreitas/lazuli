import type { StudentContractPreviewInput } from "@lazuli/domain";

type Book = { stageId: string; stageCode: string };
type Sale = { contractId: string | null; books: Book[]; paidOn: string };
type BookTerms = Pick<
  StudentContractPreviewInput,
  "stages" | "materialInstallmentsCents" | "priorMaterialPayments"
>;

type DraftInput = {
  contractId: string;
  startsOn: string | null;
  asOf: string;
  planned: { stageId: string | null; stage: { internalCode: string } | null }[];
  history: Sale[];
  sales: Book[];
  payments: (number[] | null)[];
};
export function draftBookTerms(input: DraftInput): BookTerms {
  const { planned, sales, payments } = input;
  const stages =
    planned.length > 0
      ? planned.map((book) => book.stage?.internalCode ?? "")
      : sales.map((book) => book.stageCode);
  const unknown = { stages, materialInstallmentsCents: null, priorMaterialPayments: [] };
  if (payments.length > 0) {
    if (!payments.every((row) => row !== null)) return unknown;
    if (
      planned.length > 0 &&
      (sales.length !== planned.length ||
        !planned.every((plan) => sales.some((book) => book.stageId === plan.stageId)))
    )
      return unknown;
    return { ...unknown, materialInstallmentsCents: payments.flat() };
  }
  return previouslyPaid(input, unknown);
}

function previouslyPaid(
  { planned, history, startsOn, contractId, asOf }: DraftInput,
  unknown: BookTerms,
): BookTerms {
  if (planned.length === 0 || !startsOn) return unknown;
  const prior = history.filter(
    (sale) => sale.contractId !== contractId && sale.paidOn < startsOn && sale.paidOn <= asOf,
  );
  const previous = new Map<Sale, string[]>();
  for (const plan of planned) {
    const matches = prior.filter((sale) =>
      sale.books.some((book) => book.stageId === plan.stageId),
    );
    const match = matches[0];
    if (!match || matches.length !== 1 || !plan.stage?.internalCode.trim()) return unknown;
    previous.set(match, [...(previous.get(match) ?? []), plan.stage.internalCode]);
  }
  return {
    stages: [],
    materialInstallmentsCents: [],
    priorMaterialPayments: Array.from(previous, ([sale, books]) => ({
      books,
      paidOn: sale.paidOn,
    })),
  };
}
