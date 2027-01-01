import assert from "node:assert/strict";
import { it } from "node:test";
import {
  bookView,
  booksTotal,
  duePeriod,
  parseBooks,
  splitLabel,
  suggestedBooks,
  swapBook,
  withBookPrice,
  withBookReason,
  withBookScholarship,
  withDueDate,
  withInstallmentAmount,
  withInstallments,
  type BookPrices,
  type BookStage,
  type BookView,
  type ContractBook,
} from "../../src/features/contracts/book-rows/book-rows-model.js";

const stage = (id: string, ageGroup: "ADULT" | "CHILD"): BookStage =>
  ({ id, name: id, track: { ageGroup } }) as BookStage;
const adult = stage("essentials-1", "ADULT");
const child = stage("yellow-book", "CHILD");
const prices: BookPrices = {
  adult: { cashCents: 73_440, version: "2026" },
  child: { cashCents: 50_000, version: "2026" },
  cardFeeRates: {},
};
const period = { startsOn: "2026-12-15", endsOn: "2027-12-15", firstDueDate: "2027-01-15" };
const view = (book: ContractBook): BookView => bookView(book, { prices, period });

function suggested(): ContractBook {
  const [book] = suggestedBooks(adult.id, { stages: [adult, child], prices });
  assert.ok(book);
  return book;
}

void it("opens with the book of the stage as one receivable and no payment method", () => {
  const book = suggested();
  const { netCents, lines, issue, pending } = view(book);
  assert.equal(netCents, 73_440);
  assert.equal(lines.length, 1);
  assert.equal(lines[0]?.due, "2027-01-15");
  assert.equal(lines[0]?.line.method, undefined);
  assert.equal(issue + pending, "");
});

void it("starts without books when there is no stage or no price", () => {
  assert.deepEqual(suggestedBooks(null, { stages: [adult], prices }), []);
  assert.deepEqual(suggestedBooks(adult.id, { stages: [adult], prices: null }), []);
});

void it("splits the price in monthly installments that add up to the whole", () => {
  const { lines } = view(withInstallments(suggested(), 7));
  assert.equal(lines.length, 7);
  assert.equal(
    lines.reduce((sum, { netCents }) => sum + netCents, 0),
    73_440,
  );
  assert.equal(duePeriod(lines), "15/01 a 15/07/2027");
});

void it("says the last installment apart when it keeps the odd cents", () => {
  const split = (priceCents: number, count: number): string =>
    splitLabel(
      view(withInstallments(withBookPrice(suggested(), priceCents), count)),
      undefined,
    ).replaceAll("\u00A0", " ");
  assert.equal(split(60_001, 2), "1 × R$ 300,00 + 1 × R$ 300,01");
  assert.equal(split(10_001, 3), "2 × R$ 33,33 + 1 × R$ 33,35");
  assert.equal(split(60_000, 2), "2 × R$ 300,00");
  assert.equal(split(60_001, 1), "Forma no pagamento");
  // While the price is being typed, there may be fewer cents than installments.
  assert.equal(split(1, 2), "1 × R$ 0,00 + 1 × R$ 0,01");
  assert.equal(split(0, 2), "Sem cobrança");
});

void it("asks for the reason of a scholarship only when someone tries to move on", () => {
  const book = withBookScholarship(suggested(), 50);
  assert.equal(view(book).netCents, 36_720);
  assert.equal(view(book).issue, "");
  assert.match(view(book).pending, /motivo/iu);
  assert.equal(view(withBookReason(book, "Irmão matriculado")).pending, "");
});

void it("accepts a due date outside the term with a notice and refuses dates out of order", () => {
  assert.equal(view(suggested()).notice, "");
  for (const due of ["2026-11-01", "2028-01-10"]) {
    const outside = view(withDueDate(suggested(), { index: 0, due }));
    assert.equal(outside.pending, "");
    assert.match(outside.notice, /fora da vigência/u);
  }
  const two = withInstallments(suggested(), 2);
  assert.notEqual(view(withDueDate(two, { index: 1, due: "2027-01-01" })).pending, "");
});

void it("drops an uneven split once the price changes", () => {
  const book = withInstallmentAmount(withInstallments(suggested(), 2), {
    index: 0,
    amountCents: 10_000,
    netCents: 73_440,
  });
  assert.equal(view(book).custom, true);
  assert.equal(view(withBookPrice(book, 60_000)).custom, false);
  assert.equal(view(withBookPrice(book, 60_000)).netCents, 60_000);
});

void it("changes the book and its price without losing the agreed dates", () => {
  const book = withDueDate(withInstallments(suggested(), 3), { index: 0, due: "2027-02-10" });
  const swapped = swapBook(book, { stage: child, prices });
  assert.equal(swapped.stageId, child.id);
  assert.equal(view(swapped).netCents, 50_000);
  assert.equal(view(swapped).lines.length, 3);
  assert.equal(view(swapped).lines[0]?.due, "2027-02-10");
});

void it("reads back what the form stores and totals every book", () => {
  const books = [suggested(), swapBook(suggested(), { stage: child, prices })];
  const stored = parseBooks(JSON.stringify(books));
  assert.equal(stored.length, 2);
  assert.equal(booksTotal(stored, prices), 123_440);
  assert.deepEqual(parseBooks(""), []);
});
