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
  const { consultar } = await import("./consultar.js");
  const all = await consultar(g, "lista_alunos", {});
  for (const [key, list] of [
    ["aluno", "lista_alunos"],
    ["professor", "lista_professores"],
  ] as const) {
    const ref = String(all.rows.find((r) => r[key])![key]);
    for (const value of [ref, "BUSCA_" + ref]) {
      const found = await consultar(g, list, { campoNome: key, nomeContem: value });
      assert.ok(found.total > 0 && found.rows.every((r) => r[key] === ref));
      assert.equal(found.filters[key], ref);
      const inferred = await consultar(g, list, { nomeContem: value });
      assert.deepEqual(inferred.rows, found.rows);
      const exact = await consultar(g, list, { [key]: value });
      assert.deepEqual(exact.rows, found.rows);
    }
  }
  const suffixes = new Map<string, number>();
  for (const student of students) {
    const part = student.parts.at(-1)!;
    suffixes.set(part, (suffixes.get(part) ?? 0) + 1);
  }
  const [fragment] = [...suffixes].sort((a, b) => b[1] - a[1])[0]!;
  const safeGroup = await g.question("outra coisa, quantos alunos têm " + fragment + " no nome?");
  const ref = safeGroup.match(/GRUPO_\d+/)?.[0];
  assert.ok(ref && !norm(safeGroup).includes(fragment));
  const members = new Set(students.filter((p) => norm(p.name).includes(fragment)).map((p) => p.t));
  assert.equal(g.unmask(ref), fragment);
  assert.ok(members.size > 8);
  assert.deepEqual(g.groupMembers.get(ref), members);
  const group = await consultar(g, "lista_alunos", { aluno: ref });
  const expected = all.rows.filter((r) => members.has(String(r.aluno)));
  assert.deepEqual(group.rows, expected);
  const sample = expected.find(
    (r) => r.professor && r.estagio && r.dias_da_turma && r.estagio_turma && r.trilha,
  )!;
  const stageName = g.stages.get(String(sample.estagio));
  assert.ok(stageName);
  const byName = await consultar(g, "lista_alunos", { estagio: stageName });
  const byCode = await consultar(g, "lista_alunos", { estagio: sample.estagio });
  assert.ok(byName.total > 0);
  assert.deepEqual(byName.rows, byCode.rows);
  assert.ok(all.rows.every((r) => !("nivel" in r)));
  const day = String(sample.dias_da_turma).split(", ").at(-1)!;
  const actual = await consultar(g, "lista_alunos", {
    aluno: ref,
    professor: sample.professor,
    estagio: sample.estagio,
    dias_da_turma: day,
  });
  assert.ok(actual.total > 0);
  assert.deepEqual(
    actual.rows,
    expected.filter(
      (r) =>
        r.professor === sample.professor &&
        r.estagio === sample.estagio &&
        String(r.dias_da_turma).split(", ").includes(day),
    ),
  );
  console.log({
    group: members.size,
    filtered: actual.total,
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
