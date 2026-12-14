import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TeacherDocumentPanel } from "../../src/features/teachers/teacher-document-panel";
import type { TeacherDocuments } from "../../src/features/teachers/use-teacher-documents";

void test("staff registration offers identity, contract and named extras from the first file", () => {
  const documents = { busy: false, files: [] as TeacherDocuments["files"] } as TeacherDocuments;
  const html = renderToStaticMarkup(<TeacherDocumentPanel documents={documents} />);
  assert.match(html, /RG ou CIN/u);
  assert.match(html, /Contrato/u);
  assert.equal(html.match(/type="file"/gu)?.length, 2);
  assert.match(html, /Adicionar anexo/u);
  assert.doesNotMatch(html, /Adicionar primeiro anexo/u);
});
