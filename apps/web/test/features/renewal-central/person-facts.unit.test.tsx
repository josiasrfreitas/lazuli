import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import copyPt from "../../../src/i18n/pt";
import type { Person } from "../../../src/features/renewal-central/model";
import { Facts } from "../../../src/features/renewal-central/person-facts";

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
  const silent = renderToStaticMarkup(<Facts person={person([])} />);
  assert.match(silent, new RegExp(copyPt.renewalNoGradeYet));
  assert.doesNotMatch(silent, new RegExp(copyPt.renewalGoFill));
  const asked = renderToStaticMarkup(<Facts person={person(["Sem nota"])} />);
  assert.equal(asked.split(copyPt.renewalGoFill).length - 1, 1);
});
