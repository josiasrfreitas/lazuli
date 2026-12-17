import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { canAccess, rolesFor } from "../../src/lib/access.js";
import { PAGE_ACCESS, pageAccessFor, type GuardedPage } from "../../src/lib/page-access.js";
import { staffAccessFor } from "../../src/lib/staff-access-context.js";

const APP_GROUP = fileURLToPath(new URL("../../src/app/(app)", import.meta.url));
const ADMINISTRATIVE = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"];
const FULL_ADMIN = ["SYSTEM_ADMIN", "ADMIN"];
const ADMINISTRATIVE_AND_TEACHER = [...ADMINISTRATIVE, "TEACHER"];

/** The owner's rule of 13/12/2026 for each page, written out by hand. */
const EXPECTED: Record<GuardedPage, string[]> = {
  "/": ADMINISTRATIVE,
  "/acompanhamento/intervencoes/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/acompanhamento/ocorrencias/[id]": ADMINISTRATIVE_AND_TEACHER,
  // Teachers open it for their own appearance and language; sections are in settings-sections.
  "/ajustes": ADMINISTRATIVE_AND_TEACHER,
  "/analytics": ADMINISTRATIVE,
  "/alunos": ADMINISTRATIVE,
  "/alunos/[id]": ADMINISTRATIVE,
  "/atendimentos/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/atividades": FULL_ADMIN,
  "/aulas": ADMINISTRATIVE_AND_TEACHER,
  "/aulas/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/aulas/calendario-workshop": ADMINISTRATIVE,
  "/avaliacoes": ADMINISTRATIVE_AND_TEACHER,
  "/avaliacoes/lancar": ADMINISTRATIVE_AND_TEACHER,
  "/colaboradores": FULL_ADMIN,
  "/colaboradores/[id]": FULL_ADMIN,
  "/configuracoes/presenca": ADMINISTRATIVE,
  "/contratos": ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"],
  "/design-system": ADMINISTRATIVE,
  "/despesas": FULL_ADMIN,
  "/estagios": ADMINISTRATIVE,
  "/estagios/[id]": ADMINISTRATIVE,
  "/interessados": ADMINISTRATIVE,
  "/interessados/[id]": ADMINISTRATIVE,
  "/laboratorio/assistente": ["SYSTEM_ADMIN"],
  "/laboratorio/chat": ["SYSTEM_ADMIN"],
  "/laboratorio/chat-elements": ["SYSTEM_ADMIN"],
  "/laboratorio/respostas": ["SYSTEM_ADMIN"],
  "/laboratorio/inicio": ["SYSTEM_ADMIN"],
  "/laboratorio/inicio-alternativas": ["SYSTEM_ADMIN"],
  "/laboratorio/inicio-real": ["SYSTEM_ADMIN"],
  "/organizacao": ADMINISTRATIVE,
  "/parcelas-a-pagar": FULL_ADMIN,
  "/planejamento": ADMINISTRATIVE_AND_TEACHER,
  "/professor": ["TEACHER"],
  "/professores": ADMINISTRATIVE,
  "/professores/[id]": FULL_ADMIN,
  "/proximo-semestre": ADMINISTRATIVE,
  "/recebiveis": ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"],
  "/turmas": ADMINISTRATIVE,
  "/turmas/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/turmas/formacao": ADMINISTRATIVE,
};

function guardedPages(directory: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of readdirSync(directory, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !/^(page|layout)\.tsx$/.test(entry.name)) continue;
    const source = readFileSync(path.join(entry.parentPath, entry.name), "utf8");
    const key = /requirePageAccess\("([^"]+)"\)/.exec(source)?.[1];
    if (key === undefined) continue;
    const route = `/${path.relative(directory, entry.parentPath).split(path.sep).join("/")}`;
    found.set(route === "/" ? route : route.replace(/\/$/, ""), key);
  }
  return found;
}

void describe("page access", () => {
  void it("admits to each page the profiles the owner's rule gives it", () => {
    for (const [page, roles] of Object.entries(EXPECTED)) {
      assert.deepEqual(rolesFor(PAGE_ACCESS[page as GuardedPage]), roles, page);
    }
    assert.deepEqual(Object.keys(PAGE_ACCESS).toSorted(), Object.keys(EXPECTED).toSorted());
  });

  void it("guards every page with the entry of its own route", () => {
    const guarded = guardedPages(APP_GROUP);
    for (const [route, key] of guarded) assert.equal(key, route, `${route} guards as ${key}`);
    // The home route branches by profile instead of guarding; every other entry has a page.
    assert.deepEqual([...guarded.keys(), "/"].toSorted(), Object.keys(PAGE_ACCESS).toSorted());
  });

  void it("resolves a link to its page or the closest guarded layout", () => {
    assert.equal(pageAccessFor("/aulas?visao=academico"), PAGE_ACCESS["/aulas"]);
    assert.equal(pageAccessFor("/professor/agenda"), PAGE_ACCESS["/professor"]);
    assert.equal(pageAccessFor("/recebiveis?aluno=a#topo"), PAGE_ACCESS["/recebiveis"]);
    assert.equal(pageAccessFor("/nao-existe"), null);
  });

  void it("refuses an unknown role and fails closed without a signed-in member", () => {
    assert.equal(canAccess("FINANCE" as never, PAGE_ACCESS["/alunos"]), false);
    const nobody = staffAccessFor(null);
    assert.equal(nobody.can("contracts-receivables"), false);
    assert.equal(nobody.administrative, false);
    assert.equal(staffAccessFor("COORDINATOR").can("contracts-receivables"), true);
    assert.equal(staffAccessFor("COORDINATOR").can("revenue-totals"), false);
    assert.equal(staffAccessFor("SECRETARY").administrative, true);
    assert.equal(staffAccessFor("TEACHER").administrative, false);
  });
});
