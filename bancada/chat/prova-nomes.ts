import { contexto } from "./contexto.js";
// Local fixture-only verification. No model, no contact text or names in output.
import { fixture, shutdown } from "./fixture.js";
import assert from "node:assert/strict";
try {
  await fixture();
  const { gate, norm } = await import("./gate.js");
  const g = await gate();
  const directory = [...g.ids.keys()]
    .filter((t) =>
      /^(ALUNO|INTERESSADO|PAGADOR|RESPONSAVEL|CONTATO|PROFESSOR|COLABORADOR|FORNECEDOR)_/.test(t),
    )
    .map((t) => ({ t, name: g.unmask(t), parts: norm(g.unmask(t)).split(/\s+/) }));
  const problems: string[] = [];
  let total = 0,
    tied = 0,
    full = 0;
  const counts: Record<string, number> = {};
  for (const p of directory) {
    const role = p.t.split("_")[0]!;
    counts[role] = (counts[role] ?? 0) + 1;
    const aliases = new Set([p.name, p.name.toLowerCase(), norm(p.name)]);
    if (p.parts.length > 1) {
      aliases.add(p.parts[0] + " " + p.parts.at(-1));
      for (const part of p.parts.slice(1, -1))
        if (!/^(da|de|do|dos|das)$/.test(part)) aliases.add(p.parts[0] + " " + part);
    }
    for (const literal of aliases) {
      const terms = norm(literal).split(" ");
      const fullMatch = norm(literal) === norm(p.name);
      const matches = directory.filter((v) =>
        fullMatch
          ? norm(v.name) === norm(literal)
          : terms.every((term) => v.parts.some((part) => part.startsWith(term))),
      );
      const ambiguous =
        new Set(matches.map((m) => norm(m.name))).size > 1 ||
        matches.filter((m) => m.t.startsWith(role + "_")).length > 1;
      for (const ask of [
        literal + "?",
        "qual a turma da " + literal + " agora?",
        "outra coisa, e " + literal + " hoje!",
      ]) {
        const q = await g.question("outra coisa, " + ask);
        total++;
        if (fullMatch) full++;
        if (ambiguous) tied++;
        const masked = norm(q.split("\n")[0]).replace(/\b[a-z_]+_\d+\b/g, "");
        const leak = terms.some(
          (term) => term.length >= 3 && masked.split(/[^a-z0-9]+/).includes(term),
        );
        if (
          leak ||
          q.includes("PESSOA_NAO_LOCALIZADA") ||
          (!ambiguous && !q.includes(p.t)) ||
          (fullMatch && !q.includes(p.t))
        ) {
          problems.push(
            [
              p.t,
              fullMatch ? "full" : "part",
              leak ? "leak" : "missing",
              terms.map((x) => x.length).join(","),
            ].join(" "),
          );
        }
      }
    }
  }
  let pairs = 0,
    relations = 0;
  const students = directory.filter((p) => p.t.startsWith("ALUNO_"));
  for (let i = 0; i < students.length; i++) {
    const a = students[i]!,
      b = students[(i + 1) % students.length]!;
    const safe = await g.question("outra coisa, " + a.name + " e " + b.name + " hoje?");
    assert.ok(
      safe.includes(a.t) && safe.includes(b.t) && !safe.includes(a.name) && !safe.includes(b.name),
    );
    const prior = await g.question("outra coisa, " + a.name + " agora?");
    const input = contexto(
      safe,
      [{ question: prior, answer: a.t, ids: ["r1"] }],
      new Map([
        [
          "r1",
          {
            name: "lista_alunos",
            total: 1,
            filters: { aluno: a.t },
            rows: [{ aluno: a.t }],
            columns: [],
            cut: false,
          },
        ],
      ]),
      [],
    );
    assert.ok(
      input.includes(a.t) &&
        input.includes(b.t) &&
        !input.includes(a.name) &&
        !input.includes(b.name),
    );
    pairs++;
  }
  for (const [nickname, first] of [
    ["Bia", "beatriz"],
    ["Ju", "juliana"],
    ["Re", "renata"],
    ["Rafa", "rafael"],
  ]) {
    const teacher = directory.find((p) => p.t.startsWith("PROFESSOR_") && p.parts[0] === first);
    if (!teacher) continue;
    const safe = await g.question(
      "outra coisa, prof " + nickname + " " + teacher.parts.at(-1) + " hoje?",
    );
    assert.ok(
      safe.includes(teacher.t) &&
        !safe.split("\n")[0].includes(nickname) &&
        !safe.includes(teacher.parts.at(-1)!),
    );
  }
  const { withChatToolRead } = await import("../../packages/api/src/chat/tool-read.js");
  const children = await withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    return tx.student.findMany({
      where: { deletedAt: null, guardianId: { not: null } },
      select: { id: true, guardianId: true },
    });
  });
  for (const child of children) {
    const a = students.find((p) => g.ids.get(p.t) === child.id);
    const parent = directory.find((p) => g.ids.get(p.t) === child.guardianId);
    if (!a || !parent) continue;
    const first = a.parts[0]!;
    const siblings = children.filter(
      (c) =>
        c.guardianId === child.guardianId &&
        students.some((p) => g.ids.get(p.t) === c.id && p.parts[0] === first),
    );
    if (
      siblings.length !== 1 ||
      directory.filter((p) => p.name === parent.name && p.t.startsWith("RESPONSAVEL_")).length !== 1
    )
      continue;
    const safe = await g.question(
      "outra coisa, " + parent.name + " pediu troca pro " + first + "?",
    );
    assert.ok(
      safe.includes(a.t) &&
        safe.includes(parent.t) &&
        !safe.includes(parent.name) &&
        !safe.includes(" " + first + "?"),
      "vínculo " + a.t,
    );
    relations++;
  }
  const absent = await g.question("outra coisa, o aluno Zélio Semcadastro foi o segundo?");
  const absentId = absent.match(/PESSOA_NAO_LOCALIZADA_\d+/)?.[0];
  assert.ok(absentId);
  g.unmask(students[1]!.t);
  assert.ok((await g.question("e ele tem mensalidade em aberto?")).includes(absentId));
  await g.question(students[2]!.name);
  assert.ok(!(await g.question("e ele?")).includes(absentId));
  const remembered = students.find(
    (p) => students.filter((a) => a.parts[0] === p.parts[0]).length > 1,
  )!;
  await g.question("outra coisa, " + remembered.name + " hoje?");
  for (let i = 0; i < 7; i++) await g.question("e a grade?");
  assert.ok((await g.question("e " + remembered.parts[0] + " agora?")).includes(remembered.t));
  console.log({
    pairs,
    relations,
    counts,
    total,
    full,
    tied,
    failures: problems.length,
    examples: [...new Set(problems)].slice(0, 12),
  });
  assert.equal(problems.length, 0);
} finally {
  await shutdown();
}
