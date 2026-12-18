import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { AttachmentRow } from "../../src/components/attachment-panel";
import {
  attachmentStatus,
  DOCUMENT_LIMITS,
  refusalReason,
} from "../../src/components/attachments/model";
import { fileProblem } from "../../src/components/file-upload";
import { Notes } from "../../src/components/notes";
import {
  losesWork,
  moment,
  newcomers,
  sameDraft,
  type Note,
  type NoteDraft,
  type NoteSubject,
} from "../../src/components/notes/model";
import { Timeline } from "../../src/components/timeline";
import { TooltipProvider } from "../../src/components/tooltip";

const pdf = (content: string): File => new File([content], "a.pdf", { type: "application/pdf" });

void it("says why a file is refused, and nothing about a good one", () => {
  assert.equal(refusalReason(pdf("x"), DOCUMENT_LIMITS), null);
  assert.equal(refusalReason(pdf(""), DOCUMENT_LIMITS), "Arquivo vazio");
  assert.equal(
    refusalReason(new File(["x"], "a.mp4", { type: "video/mp4" }), DOCUMENT_LIMITS),
    "Só PDF, JPG ou PNG",
  );
  assert.equal(refusalReason(pdf("1234"), { ...DOCUMENT_LIMITS, maxSize: 3 }), "Maior que 3 B");
});

void it("applies the stricter limit of a format", () => {
  const limits = { maxSize: 10, maxSizeByType: { "application/pdf": 2 } };
  assert.equal(fileProblem(pdf("123"), limits), "size");
});

void it("shows the state of a transfer in words and announces a failure", () => {
  assert.equal(attachmentStatus({ state: "ready" }), null);
  assert.equal(attachmentStatus({ state: "sending", progress: 39.6 }), "Enviando 40%");
  const markup = renderToStaticMarkup(
    <AttachmentRow
      file={{ type: "image/png", url: "", state: "failed" }}
      subtitle="2 KB"
      title="foto.png"
    />,
  );
  assert.match(markup, /role="alert">Não enviado</u);
  assert.doesNotMatch(markup, /2 KB/u);
});

void it("tells who starts to see a note when its subject changes", () => {
  const subjects: NoteSubject[] = [
    { id: "all", label: "Geral", audience: ["Administração", "Secretaria"] },
    { id: "own", label: "Pessoal", audience: ["Administração"] },
  ];
  assert.deepEqual(newcomers(subjects, { from: "own", to: "all" }), ["Secretaria"]);
  assert.deepEqual(newcomers(subjects, { from: "all", to: "own" }), []);
});

void it("knows a change from work that would be lost", () => {
  const draft: NoteDraft = { body: "a", subject: "general", files: [] };
  assert.equal(sameDraft(draft, { ...draft }), true);
  assert.equal(sameDraft(draft, { ...draft, subject: "money" }), false);
  assert.equal(losesWork(draft, { ...draft, subject: "money" }), false);
  assert.equal(losesWork(draft, { ...draft, body: "ab" }), true);
});

void it("writes the moment in the time of the school", () => {
  assert.equal(moment("2026-12-18T01:20:00Z"), "17/12/2026 22:20");
});

void it("offers nothing to write or change while only reading", () => {
  const note: Note = {
    id: "a",
    author: "Ana",
    at: "2026-12-18T01:20:00Z",
    body: "Texto",
    subject: "general",
    files: [],
    editable: true,
  };
  const markup = renderToStaticMarkup(
    <TooltipProvider>
      <Notes notes={[note]} readOnly subjects={[{ id: "general", label: "Geral" }]} title="Notas" />
    </TooltipProvider>,
  );
  assert.match(markup, /Texto/u);
  assert.doesNotMatch(markup, /Anotar|Editar|Remover/u);
});

void it("keeps no empty heading over a timeline without one", () => {
  const render = (label: string): string =>
    renderToStaticMarkup(
      <Timeline groups={[{ id: "a", label, items: [{ id: "b", title: "c" }] }]} />,
    );
  assert.doesNotMatch(render(""), /<header|aria-label/u);
  assert.match(render("Hoje"), /<header/u);
});
