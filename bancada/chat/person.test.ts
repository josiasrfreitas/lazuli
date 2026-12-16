import { test } from "node:test";
import assert from "node:assert/strict";
import { personSpans } from "./person.js";
import type { DirectoryEntry } from "./pseudonyms.js";

function conversation(teacherContext = false, missingTeacher?: string) {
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
        teacherContext,
        missingTeacher,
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
test("termo de catálogo também pode ser sobrenome", () => {
  const directory: DirectoryEntry[] = [{ id: "1", kind: "ALUNO", name: "Tiago Solar" }];
  const check = (q: string) => {
    const refs = new Map<string, string>();
    return personSpans(
      q,
      {
        directory,
        vocabulary: new Set(["solar", "inicial"]),
        families: new Map(),
        mentioned: new Set(),
        shown: new Set(),
        token: () => "ALUNO_1",
        reference: () => "SEM",
      },
      refs,
    ).value;
  };
  assert.equal(check("turmas de Inicial"), "turmas de Inicial");
  assert.equal(check("curso Solar"), "curso Solar");
  assert.doesNotMatch(check("quem é Solar?"), /Solar/);
  assert.doesNotMatch(check("aluno Tiago Solar"), /Tiago|Solar/);
  assert.equal(check("professora dessa turma"), "professora dessa turma");
});
test("grupo por sobrenome não corta oito nem mistura papéis", async () => {
  const { nameGroups } = await import("./grupos-nomes.js");
  const directory: DirectoryEntry[] = Array.from({ length: 12 }, (_, i) => ({
    kind: "ALUNO",
    id: String(i),
    name: "Pessoa " + i + " Ferreira",
  }));
  directory.push({ kind: "PAGADOR", id: "x", name: "Outra Ferreira" });
  const groups = nameGroups(directory, (id) => id);
  groups.observe("todos os alunos das duas turmas");
  const first = groups.group("Ferreira", "quantos têm ", " no nome?")!;
  assert.equal(groups.values.get(first.id)?.size, 12);
  assert.ok(!groups.values.get(first.id)?.has("x"));
  assert.ok(!first.note.includes("Ferreira"));
  assert.equal(groups.group("Ferreira", "qual é o ", "?"), undefined);
});
test("verbos e palavras comuns não são nomes desconhecidos, mas o cadastro prevalece", () => {
  const q = conversation();
  assert.equal(q("quantas faltas de aluno houve?").trim(), "quantas faltas de aluno houve?");
  assert.equal(q("os de segunda").trim(), "os de segunda");
  assert.match(q("e os pagamentos do Paulo Dias?"), /ALUNO_6/);
  assert.match(q("a aluna Zélia Silva veio?"), /AUSENTE/);
});

test("a requested teacher cannot resolve to a student, even after a prior mention", () => {
  const ask = conversation();
  assert.match(ask("a aluna Rita Freitas veio?"), /ALUNO_3/);
  const mismatch = ask("a professora Rita Freitas deu aula?");
  assert.match(mismatch, /AUSENTE.*sem correspondência como PROFESSOR.*ALUNO/);
  assert.doesNotMatch(mismatch, /ALUNO_3/);
  assert.match(ask("e o professor Paulo?"), /PROFESSOR_5/);
});

test("ambiguous classroom ownership records the absence of a teacher without losing the student", () => {
  const ask = conversation();
  assert.match(ask("qual a turma de Paulo Dias?"), /ALUNO_6.*Nenhum professor/);
  assert.doesNotMatch(ask("quem é o aluno Paulo Dias?"), /Nenhum professor/);
});

test("a teacher table disambiguates class ownership without overriding an explicit student", () => {
  const ask = conversation(true);
  const mismatch = ask("e a turma da Rita?");
  assert.match(mismatch, /AUSENTE.*PROFESSOR/);
  assert.doesNotMatch(mismatch, /ALUNO_\d/);
  assert.match(ask("e a turma do Paulo?"), /PROFESSOR_5/);
  assert.match(ask("e a turma da aluna Rita Freitas?"), /ALUNO_3/);
});

test("a repeated missing teacher name stays unresolved unless the role changes", () => {
  const ask = conversation(false, "Rita Freitas");
  assert.doesNotMatch(ask("e a Rita Freitas?"), /ALUNO_3/);
  assert.match(ask("e a aluna Rita Freitas?"), /ALUNO_3/);
});
