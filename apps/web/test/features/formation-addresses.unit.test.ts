import assert from "node:assert/strict";
import { it } from "node:test";

import {
  academicPeriodsUrl,
  formationUrl,
  isOldFormationAddress,
  renewalUrl,
} from "../../src/features/class-formation/links";

void it("takes each old class formation address to the place that does the same now", () => {
  const cases: [Parameters<typeof formationUrl>[0], string][] = [
    [{}, "/turmas/formacao"],
    [{ semestre: "s1" }, "/turmas/formacao?semestre=s1"],
    [{ semestre: "s1", visao: "review" }, "/turmas/formacao?semestre=s1"],
    [{ visao: "agenda" }, "/turmas/formacao?visao=semana"],
    [{ visao: "calendar", semestre: "s1" }, academicPeriodsUrl],
    [{ semestre: "s1", turma: "p1", visao: "review" }, "/turmas/formacao/turma/p1?semestre=s1"],
    [{ alunoFormacao: "a1" }, "/turmas/formacao/pessoa/a1"],
    [{ vinculos: "blocked" }, "/turmas/formacao?filtro=atencao"],
    [{ vinculos: "all" }, "/turmas/formacao"],
    [{ vinculos: "all", saidaVinculo: "todas" }, "/turmas/formacao?filtro=saem"],
    [{ leadFormacao: "l1" }, "/turmas/formacao?interessado=l1"],
    [{ turma: "../alunos" }, "/turmas/formacao/turma/..%2Falunos"],
  ];
  for (const [values, expected] of cases) assert.equal(formationUrl(values), expected);
});

void it("redirects only an address of the old screen, and never in a circle", () => {
  for (const values of [
    { turma: "p1" },
    { visao: "review" },
    { vinculos: "ready" },
    { leadFormacao: "l1" },
    { visao: "agenda" },
  ]) {
    assert.equal(isOldFormationAddress(values), true);
    const query = new URL(formationUrl(values), "https://lazuli.local").searchParams;
    assert.equal(isOldFormationAddress(Object.fromEntries(query)), false);
  }
  assert.equal(
    isOldFormationAddress({ semestre: "s1", filtro: "saem", visao: "semana", interessado: "l1" }),
    false,
  );
});

void it("keeps the page and every parameter of a re-enrollment address", () => {
  assert.equal(renewalUrl([], {}), "/turmas/formacao");
  assert.equal(
    renewalUrl([], { semestre: "s1", filtro: "atencao" }),
    "/turmas/formacao?semestre=s1&filtro=atencao",
  );
  assert.equal(
    renewalUrl(["pessoa", "a1"], { semestre: "s1", lista: "turma" }),
    "/turmas/formacao/pessoa/a1?semestre=s1&lista=turma",
  );
  assert.equal(
    renewalUrl(["turma", "p1"], { lado: ["1", "2"] }),
    "/turmas/formacao/turma/p1?lado=1&lado=2",
  );
});
