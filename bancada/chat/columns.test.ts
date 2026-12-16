import test from "node:test";
import assert from "node:assert/strict";
import { indexed, visibleRows } from "./columns.js";
import { schemas } from "./analises.js";
test("as colunas adicionais continuam no esquema e no cálculo, fora da amostra inicial", () => {
  const detail = Object.values(schemas)
    .flatMap((s) => Object.keys(s))
    .filter((k) => !indexed(k));
  assert.deepEqual([...new Set(detail)].sort(), [
    "publicada_em",
    "recusada_em",
    "registro_com_chamada",
    "situacao_cadastro",
    "vencimento_acordado",
    "vencimento_anterior",
  ]);
  const row = { publicada: true, publicada_em: "2026-10-20" };
  assert.deepEqual(visibleRows([row]), [{ publicada: true }]);
  assert.equal(row.publicada_em, "2026-10-20");
});
