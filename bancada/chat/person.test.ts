import { test } from "node:test";
import assert from "node:assert/strict";
import { personSpans } from "./person.js";
import type { DirectoryEntry } from "./pseudonyms.js";

function conversation() {
  const directory: DirectoryEntry[] = [
    { id: "1", kind: "ALUNO", name: "Rita Maria Faria" },
    { id: "2", kind: "PAGADOR", name: "Rita Maria Faria" },
    { id: "3", kind: "ALUNO", name: "Rita Freitas" },
    { id: "4", kind: "ALUNO", name: "Paulo Faria" },
    { id: "5", kind: "PROFESSOR", name: "Paulo Mendes" },
    { id: "6", kind: "ALUNO", name: "Paulo Dias" },
  ];
  const mentioned = new Set<string>();
  const families = new Map([
    ["1", "A"],
    ["4", "A"],
  ]);
  return (value: string) => {
    const refs = new Map<string, string>();
    const spans = personSpans(
      value,
      {
        directory,
        mentioned,
        shown: new Set(),
        families,
        token: (id) => directory.find((p) => p.id === id)!.kind + "_" + id,
        reference: (_, a) => (a ? "AMBIGUA" : "AUSENTE"),
      },
      refs,
    );
    for (const id of spans.selected) mentioned.add(id);
    let safe = spans.value;
    for (const [k, v] of refs) safe = safe.replaceAll(k, v);
    safe += " " + spans.notes.join(" ");
    assert.doesNotMatch(safe, /Rita|Maria|Faria|Paulo|Dias|Freitas|Mendes|Souza|Silva|Zélia/iu);
    return safe;
  };
}
test("nome não encontrado não vira o primeiro de mesmo prenome", () => {
  const q = conversation();
  assert.match(
    q("a rita souza pagou? e o total da turma?"),
    /AUSENTE pagou.*total da turma.*ALUNO_1/,
  );
  assert.match(q("a aluna Zélia Silva veio?"), /AUSENTE/);
});
test("parcial, papéis e contexto da mesma pessoa", () => {
  const q = conversation();
  assert.match(q("Rita Faria tem contrato?"), /ALUNO_1.*PAGADOR_2/);
  q("e as notas dela?");
  q("e no semestre anterior?");
  q("ela tem faltas?");
  assert.match(q("e a Rita?"), /ALUNO_1/);
  assert.match(q("e o irmão Paulo?"), /ALUNO_4/);
});
test("homônimo, docente e parcial único", () => {
  const q = conversation();
  assert.match(q("o Paulo veio?"), /AMBIGUA.*ALUNO_4.*PROFESSOR_5/);
  assert.match(q("o professor Paulo veio?"), /PROFESSOR_5/);
  assert.match(q("e a Rita Freitas?"), /ALUNO_3/);
});
test("nome completo prevalece sobre papel inferido e duas referências ficam distintas", () => {
  const q = conversation();
  assert.match(q("qual a turma da Rita Maria Faria agora?"), /ALUNO_1/);
  assert.match(q("Rita Faria e Rita Freitas"), /ALUNO_1 e ALUNO_3/);
  for (let i = 0; i < 7; i++) q("qual o horário?");
  assert.match(q("e a Rita Faria hoje?"), /ALUNO_1/);
});
