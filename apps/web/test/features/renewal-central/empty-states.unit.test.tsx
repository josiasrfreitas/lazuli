import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import copyPt from "../../../src/i18n/pt";
import { FilterCount, FilterEmpty, LoadFailure } from "../../../src/features/renewal-central/empty";

const noop = (): void => {};

void it("explains an empty filter and offers every class", () => {
  const html = renderToStaticMarkup(<FilterEmpty evaluated={3} filter="saem" showAll={noop} />);
  assert.match(html, new RegExp(copyPt.renewalNoExits));
  assert.match(html, new RegExp(copyPt.viewAllClasses));
});

void it("tells apart a filter with nobody rated from one with nobody at risk", () => {
  const unrated = renderToStaticMarkup(
    <FilterEmpty evaluated={0} filter="atencao" showAll={noop} />,
  );
  const rated = renderToStaticMarkup(<FilterEmpty evaluated={5} filter="atencao" showAll={noop} />);
  assert.match(unrated, new RegExp(copyPt.renewalNotRated));
  assert.match(rated, new RegExp(copyPt.renewalNobodyAtRisk));
});

void it("offers a retry when the Central fails to load", () => {
  const html = renderToStaticMarkup(<LoadFailure retry={noop} />);
  assert.match(html, new RegExp(copyPt.renewalNotLoaded));
});

void it("replaces only the attention count when academic records are absent", () => {
  const count = (hasAcademicData: boolean, filter: "atencao" | "saem"): string =>
    renderToStaticMarkup(
      <FilterCount amount={7} filter={filter} hasAcademicData={hasAcademicData} />,
    );
  assert.match(count(false, "atencao"), new RegExp(copyPt.renewalNotRated));
  assert.doesNotMatch(count(false, "atencao"), />7</);
  assert.match(count(true, "atencao"), />7</);
  assert.match(count(false, "saem"), />7</);
});
