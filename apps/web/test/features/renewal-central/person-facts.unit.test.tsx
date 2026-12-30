import assert from "node:assert/strict";
import { it } from "node:test";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { renderToStaticMarkup } from "react-dom/server";

import copyPt from "../../../src/i18n/pt";
import type { Person, PersonDetail } from "../../../src/features/renewal-central/model";
import { Facts } from "../../../src/features/renewal-central/person-facts";
import {
  EnrollmentFact,
  type Lacks,
} from "../../../src/features/renewal-central/person-enrollment";

const NOTHING: Lacks = { warnings: [], bookMissing: false };
const person = (gaps: string[]): Person => {
  const facts: Partial<Person> = {
    grade: null,
    attendance: null,
    sourceClassId: "00000000-0000-4000-8000-000000000001",
    gaps,
    hold: [],
    warn: [],
    entry: null,
    exit: null,
    finance: null,
    financeGap: "Acesso financeiro restrito",
    renewal: null,
  };
  return facts as Person;
};

void it("offers to fill a grade or attendance only when the server asks for it", () => {
  const silent = renderToStaticMarkup(
    <Facts enrollment={null} person={person([])} lacks={NOTHING} />,
  );
  assert.match(silent, new RegExp(copyPt.renewalNoGradeYet));
  assert.doesNotMatch(silent, new RegExp(copyPt.renewalGoFill));
  const asked = renderToStaticMarkup(
    <Facts enrollment={null} person={person(["Sem nota"])} lacks={NOTHING} />,
  );
  assert.equal(asked.split(copyPt.renewalGoFill).length - 1, 1);
});

type Enrollment = NonNullable<PersonDetail["enrollment"]>;
const covered: Enrollment = {
  semester: "2027.1",
  current: {
    id: "e",
    start: "2027-02-01",
    end: "2027-12-15",
    agreed: true,
    semesters: ["2027.1", "2027.2"],
  },
  last: null,
  fee: { state: "paid", on: null },
  book: { state: "paid", on: null },
};
const line = (enrollment: Enrollment | null, lacks: Partial<Lacks> = {}): string =>
  renderToStaticMarkup(
    <NuqsTestingAdapter>
      <EnrollmentFact
        enrollment={enrollment}
        person={person([])}
        lacks={{ ...NOTHING, ...lacks }}
      />
    </NuqsTestingAdapter>,
  );

void it("tells a settled enrollment quietly, and puts a badge only on what is missing", () => {
  const settled = line(covered);
  assert.match(settled, /01\/02\/2027 a 15\/12\/2027/);
  assert.match(settled, /Taxa paga · Livro pago/);
  assert.doesNotMatch(settled, /data-slot="badge"/);
  const next = line(covered, { bookMissing: true });
  assert.match(next, new RegExp(copyPt.contractsBookToBuy));
  assert.doesNotMatch(next, /Livro pago/);
  const late = line({ ...covered, book: { state: "late", on: "2027-02-10" } });
  assert.match(late, /Cobrança de livro venceu em 10\/02\/2027/);
  assert.equal(late.split('data-slot="badge"').length - 1, 1);
});

void it("never asks to buy a book that is already sold and only waits for the payment", () => {
  const late = { state: "late", on: "2027-02-10" } as const;
  const overdue = line({ ...covered, book: late, bookSold: true }, { bookMissing: true });
  assert.match(overdue, /Cobrança de livro venceu/);
  assert.doesNotMatch(overdue, new RegExp(copyPt.contractsBookToBuy));
  const warned = line(covered, {
    bookMissing: true,
    warnings: ["Material sem compra registrada"],
  });
  assert.equal(warned.split('data-slot="badge"').length - 1, 1);
  const elsewhere = line({ ...covered, bookSold: true }, { bookMissing: true });
  assert.match(elsewhere, new RegExp(copyPt.contractsBookUnpaid));
  assert.doesNotMatch(elsewhere, new RegExp(copyPt.contractsBookToBuy));
});

void it("says once that the semester has no contract, beside the enrollment that ends before", () => {
  const html = line(
    {
      ...covered,
      current: null,
      last: { id: "p", start: "2026-02-01", end: "2026-12-15", semesters: ["2026.1", "2026.2"] },
      fee: null,
      book: null,
    },
    { warnings: ["Sem contrato vigente"] },
  );
  assert.match(html, /Próximo período, 2027\.1/);
  assert.match(html, /Matrícula atual, 2026\.1|Última matrícula, 2026\.1/);
  assert.equal(html.split("Sem contrato").length - 1, 1);
});

void it("tells nothing of the contract to who may not see it", () => {
  assert.match(line(null), /Acesso financeiro restrito/);
});
